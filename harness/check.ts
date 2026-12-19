// The gate: run one short turn of a pristine CC binary without and with the mods, capture the
// first main request of each through an in-process proxy, and judge every prompt-trim rule:
// its find must occur in the stock request and must be gone from the modded one.
//
// Usage: bun harness/check.ts <version> [--model <alias>]
// Writes versions/<v>/{baseline.md,modded.md,check.json}. Exit 0 pass, 1 fail, 2 could not run.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '..')
const PROMPT = 'Reply with exactly: ok'
const TOKEN_FILE = join(process.env.HOME ?? '', '.config/fleet/secrets/claude-oauth')

// The fleet's launch configuration, as wclaude sets it: the prompt is checked as the fleet sees it.
const FLEET_ENV: Record<string, string> = {
  ENABLE_CLAUDEAI_MCP_SERVERS: '0',
  CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH: '1',
  CLAUDE_CODE_DISABLE_WORKFLOWS: '1',
  CLAUDE_CODE_DISABLE_CRON: '1',
  // Read by the mods.
  CLAUDE_CODE_DISABLED_BUNDLED_SKILLS: '*',
  CLAUDE_CODE_DISABLED_SKILLS: 'fast,usage-credits,cost,deep-research,init,review,security-review,release-notes,'
    + 'terminal-setup,autofix-pr,mobile,team-onboarding,install-github-app,install-slack-app,feedback,chrome,'
    + 'workflows,teleport,remote-env',
  CLAUDE_CODE_PREFER_PROJECT_SKILLS: 'unslop,technical-writing,session-search',
  CLAUDE_CODE_IMMEDIATE_TOOLS: 'AskUserQuestion',
  CLAUDE_CODE_HIDDEN_AGENTS: 'Plan',
}
const DISALLOWED = 'NotebookEdit,EnterWorktree,ExitWorktree,Workflow,ReportFindings,EnterPlanMode,ExitPlanMode'

function die(msg: string): never {
  console.error(`check: ${msg}`)
  process.exit(2)
}

const args = process.argv.slice(2)
const version = args[0] ?? die('usage: bun harness/check.ts <version> [--model <alias>]')
const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'opus'
const bin = join(ROOT, 'upstream', version, 'claude')
if (!existsSync(bin)) die(`no binary at ${bin}; run \`just fetch ${version}\``)
if (!existsSync(TOKEN_FILE)) die(`no setup-token at ${TOKEN_FILE}`)
const token = readFileSync(TOKEN_FILE, 'utf8').trim()

// --- proxy: forwards to Anthropic, keeps each request of the current run ---
type Captured = { run: string; headers: Record<string, string>; body: any }
const captured: Captured[] = []
let currentRun = ''
const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url)
    const raw = new Uint8Array(await req.arrayBuffer())
    const headers = Object.fromEntries(req.headers)
    if (raw.length && req.headers.get('content-type')?.includes('json') && !req.headers.get('content-encoding')) {
      captured.push({ run: currentRun, headers, body: JSON.parse(new TextDecoder().decode(raw)) })
    }
    const fwd = new Headers(req.headers)
    fwd.delete('host')
    const res = await fetch(`https://api.anthropic.com${url.pathname}${url.search}`, {
      method: req.method, headers: fwd, body: raw.length ? raw : undefined, decompress: false,
    } as RequestInit)
    return new Response(res.body, { status: res.status, headers: res.headers })
  },
})

// --- one interactive turn in a tmux pane: `-p` gets a different prompt and fewer tools ---
// HOME is a throwaway dir under /tmp because CC reads instruction files from every ancestor dir;
// the pane runs on a private tmux socket under `env -i`, so nothing of this session leaks in.
const shq = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
const tmux = (...a: string[]) => Bun.spawnSync(['tmux', '-L', 'cc-check', '-f', '/dev/null', ...a]).stdout.toString()

async function until(what: string, ok: () => boolean, ms: number) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(500)) if (ok()) return
  throw new Error(`timed out waiting for ${what}`)
}

async function turn(run: string, pluginDirs: string[]) {
  const home = mkdtempSync('/tmp/cc-check-')
  const work = join(home, 'work')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(work)
  // Pre-accepted onboarding and folder trust, so the first screen is the prompt.
  writeFileSync(join(home, '.claude/.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, theme: 'dark',
    projects: { [work]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } },
  }))
  const env: Record<string, string> = {
    HOME: home, PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', TERM: 'xterm-256color',
    CLAUDE_CONFIG_DIR: join(home, '.claude'), DISABLE_AUTOUPDATER: '1',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.port}`,
    // Without it CC treats the proxy as a gateway and sends a different prompt.
    _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: '1',
    ...FLEET_ENV,
  }
  const argv = [bin, '--model', model, '--disallowed-tools', DISALLOWED, ...pluginDirs.flatMap(d => ['--plugin-dir', d])]
  const cmd = `exec env -i ${Object.entries(env).map(([k, v]) => `${k}=${shq(v)}`).join(' ')} ` +
    `CLAUDE_CODE_OAUTH_TOKEN="$(cat ${shq(TOKEN_FILE)})" ${argv.map(shq).join(' ')}`
  currentRun = run
  const pane = () => tmux('capture-pane', '-p', '-t', run)
  const main = () => captured.find(c => c.run === run && c.headers['x-claude-code-request-class'] === 'main' && c.body?.messages)
  let out = ''
  try {
    tmux('new-session', '-d', '-s', run, '-x', '160', '-y', '50', '-c', work, `sh -c ${shq(cmd)}`)
    await until(`${run} prompt`, () => pane().includes('❯'), 60_000)
    tmux('send-keys', '-t', run, '-l', PROMPT)
    tmux('send-keys', '-t', run, 'Enter')
    await until(`${run} reply`, () => !!main() && /●\s+ok\b/i.test(pane()), 180_000)
  } catch (err) {
    out = String(err)
  } finally {
    out = `${out}\n${pane()}`
    tmux('kill-session', '-t', run)
    rmSync(home, { recursive: true, force: true })
  }
  return { out, replied: /●\s+ok\b/i.test(out), request: main(), home }
}

// --- the request as readable text: what the model is sent, volatile parts removed ---
function render(request: Captured, home: string): string {
  const b = request.body
  const parts = [`# ${b.model}`]
  b.system.forEach((s: any, i: number) => {
    if (!s.text.startsWith('x-anthropic-billing-header')) parts.push(`## system ${i}\n${s.text}`)
  })
  for (const t of b.tools ?? []) parts.push(`## tool ${t.name}\n${t.description ?? ''}`)
  b.messages.forEach((m: any, i: number) => {
    const blocks = typeof m.content === 'string' ? [{ text: m.content }] : m.content
    blocks.forEach((c: any, j: number) => c.text && parts.push(`## message ${i}.${j} (${m.role})\n${c.text}`))
  })
  // Per-run paths and ids would make every snapshot differ from the last.
  return parts.join('\n\n')
    .replaceAll(home, '<home>')
    .replace(/cc-check-[A-Za-z0-9]{6}/g, 'cc-check-XXXXXX')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>') + '\n'
}

const expose = join(ROOT, 'harness/expose')
const mods = readdirSync(join(ROOT, 'mods')).map(m => join(ROOT, 'mods', m)).filter(d => existsSync(join(d, '.claude-plugin/plugin.json')))

const base = await turn('baseline', [expose])
const modded = await turn('modded', [expose, ...mods])
server.stop(true)

for (const [name, r] of [['baseline', base], ['modded', modded]] as const) {
  if (!r.request) die(`${name} run captured no main request:\n${r.out.slice(-2000)}`)
}

const failed: { id: string; reason: string }[] = []
const passed: string[] = []
if (/did not load/.test(modded.out)) failed.push({ id: 'mods-load', reason: modded.out.match(/.*did not load.*/)![0] })
else passed.push('mods-load')
if (!modded.replied) failed.push({ id: 'modded-turn', reason: modded.out.trim().slice(-300) })
else passed.push('modded-turn')

const baseText = render(base.request!, base.home)
const modText = render(modded.request!, modded.home)
const { RULES } = await import(join(ROOT, 'mods/prompt-trim/hooks/rules.ts'))
const has = (text: string, find: string | RegExp) =>
  typeof find === 'string' ? text.includes(find) : new RegExp(find.source, find.flags.replace('g', '')).test(text)
for (const r of RULES) {
  if (!has(baseText, r.find)) failed.push({ id: r.id, reason: 'find not in the stock request' })
  else if (has(modText, r.find)) failed.push({ id: r.id, reason: 'find still in the modded request' })
  else passed.push(r.id)
}

const dir = join(ROOT, 'versions', version)
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'baseline.md'), baseText)
writeFileSync(join(dir, 'modded.md'), modText)
const total = passed.length + failed.length
const record = { version, model, success: failed.length === 0, total, passed, failed, skipped: [] as string[] }
writeFileSync(join(dir, 'check.json'), JSON.stringify(record, null, 2) + '\n')
for (const f of failed) console.log(`FAIL ${f.id}: ${f.reason}`)
console.log(`${record.success ? 'PASS' : 'FAIL'} ${version}: ${passed.length}/${total} (stock ${baseText.length} chars, modded ${modText.length})`)
process.exit(record.success ? 0 : 1)
