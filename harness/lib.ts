// Shared by the gate (check.ts) and the kit (kit.ts): the fleet's launch configuration, a hermetic
// HOME, the command that launches a pristine binary in it, the capture proxy and the request render.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dir, '..')
export const TOKEN_FILE = join(process.env.HOME ?? '', '.config/fleet/secrets/claude-oauth')

// The fleet's launch configuration, as wclaude (.agentic) sets it. When wclaude changes, change it here.
export const FLEET_ENV: Record<string, string> = {
  ENABLE_CLAUDEAI_MCP_SERVERS: '0',
  CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH: '1',
  CLAUDE_CODE_DISABLE_WORKFLOWS: '1',
  CLAUDE_CODE_DISABLE_CRON: '1',
  // From the fleet's settings.json `env` (.agentic dot_claude/settings.json).
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1',
  CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: '1',
  // Read by the mods.
  CLAUDE_CODE_DISABLED_BUNDLED_SKILLS: '*',
  CLAUDE_CODE_DISABLED_SKILLS: 'fast,usage-credits,cost,deep-research,init,review,security-review,release-notes,'
    + 'terminal-setup,autofix-pr,mobile,team-onboarding,install-github-app,install-slack-app,feedback,chrome,'
    + 'workflows,teleport,remote-env',
  CLAUDE_CODE_PREFER_PROJECT_SKILLS: 'unslop,technical-writing,session-search',
  CLAUDE_CODE_IMMEDIATE_TOOLS: 'AskUserQuestion',
  CLAUDE_CODE_HIDDEN_AGENTS: 'Plan,statusline-setup',
}
export const DISALLOWED = 'NotebookEdit,EnterWorktree,ExitWorktree,Workflow,ReportFindings,EnterPlanMode,ExitPlanMode,'
  + 'RemoteTrigger,PublishPlugin,PushNotification,SavePlugin'

export function binary(version: string): string {
  const bin = join(ROOT, 'upstream', version, 'claude')
  if (!existsSync(bin)) throw new Error(`no binary at ${bin}; run \`just fetch ${version}\``)
  if (!existsSync(TOKEN_FILE)) throw new Error(`no setup-token at ${TOKEN_FILE}`)
  return bin
}

export function modDirs(): string[] {
  return readdirSync(join(ROOT, 'mods')).map(m => join(ROOT, 'mods', m))
    .filter(d => existsSync(join(d, '.claude-plugin/plugin.json')))
}

// A throwaway HOME under /tmp: CC reads instruction files from every ancestor of its working dir,
// so a dir under the real $HOME would pull in ~/.claude/CLAUDE.md. Onboarding and folder trust come
// pre-accepted, so the first screen is the prompt.
export function makeHome(prefix: string, cwd?: string): { home: string; work: string } {
  const home = mkdtempSync(`/tmp/${prefix}-`)
  const work = cwd ? resolve(cwd) : join(home, 'work')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(work, { recursive: true })
  writeFileSync(join(home, '.claude/.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, theme: 'dark',
    projects: { [work]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } },
  }))
  return { home, work }
}

export const shq = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`

// One `sh -c` command: `env -i`, so nothing of the calling session leaks in; the token is read at
// launch, never placed on a command line. With a proxy port, every request goes through it.
export function launchCommand(bin: string, home: string, args: string[], opts: { port?: number; env?: Record<string, string> } = {}): string {
  const env: Record<string, string> = {
    HOME: home, PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', TERM: 'xterm-256color',
    CLAUDE_CONFIG_DIR: join(home, '.claude'), DISABLE_AUTOUPDATER: '1',
    ...(opts.port ? {
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${opts.port}`,
      // Without it CC treats the proxy as a gateway and sends a different prompt.
      _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: '1',
    } : {}),
    ...opts.env,
  }
  return `exec env -i ${Object.entries(env).map(([k, v]) => `${k}=${shq(v)}`).join(' ')} `
    + `CLAUDE_CODE_OAUTH_TOKEN="$(cat ${shq(TOKEN_FILE)})" ${[bin, ...args].map(shq).join(' ')}`
}

export type Captured = { run: string; headers: Record<string, string>; body: any }

// Forwards to Anthropic and keeps every JSON request, labelled with the run set at the time.
export function startProxy() {
  const captured: Captured[] = []
  let run = ''
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    idleTimeout: 0,
    async fetch(req) {
      const url = new URL(req.url)
      const raw = new Uint8Array(await req.arrayBuffer())
      if (raw.length && req.headers.get('content-type')?.includes('json') && !req.headers.get('content-encoding')) {
        captured.push({ run, headers: Object.fromEntries(req.headers), body: JSON.parse(new TextDecoder().decode(raw)) })
      }
      const fwd = new Headers(req.headers)
      fwd.delete('host')
      const res = await fetch(`https://api.anthropic.com${url.pathname}${url.search}`, {
        method: req.method, headers: fwd, body: raw.length ? raw : undefined, decompress: false,
      } as RequestInit)
      return new Response(res.body, { status: res.status, headers: res.headers })
    },
  })
  return {
    port: server.port,
    captured,
    setRun: (r: string) => { run = r },
    main: (r = run) => captured.find(c => c.run === r && c.headers['x-claude-code-request-class'] === 'main' && c.body?.messages),
    stop: () => server.stop(true),
  }
}

// The request as readable text: what the model is sent, volatile parts removed.
export function render(request: Captured, home: string): string {
  const b = request.body
  const parts = [`# ${b.model}`]
  b.system.forEach((s: any, i: number) => {
    if (!s.text.startsWith('x-anthropic-billing-header')) parts.push(`## system ${i}\n${s.text}`)
  })
  const texts: string[] = b.messages.flatMap((m: any) =>
    typeof m.content === 'string' ? [m.content] : m.content.map((c: any) => c.text ?? ''))
  // The harness un-defers built-ins to check their text; the request's own deferred list (one name per
  // line, up to a blank line) says which ones a real session loads only through ToolSearch.
  const HEADER = 'The following deferred tools are now available'
  const block = texts.find(t => t.includes(HEADER)) ?? ''
  const listing = block.slice(block.indexOf(HEADER)).split('\n\n')[0]
  const deferred = new Set(listing.split('\n').slice(1).map(l => l.split(':')[0].trim()))
  for (const t of b.tools ?? []) {
    parts.push(`## tool ${t.name}${deferred.has(t.name) ? ' (deferred in real sessions)' : ''}\n${t.description ?? ''}`)
  }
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
