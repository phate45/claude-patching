// The gate: run one short interactive turn of a pristine CC binary without and with the mods,
// capture the first main request of each, and judge every prompt-trim rule: its find must occur
// in the stock request and must be gone from the modded one.
//
// Usage: bun harness/check.ts <version> [--model <alias>] [--out <dir>]
// Writes versions/<v>/{baseline.md,modded.md,check.json}, or into --out for a look that is not the gate. Exit 0 pass, 1 fail, 2 could not run.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { binary, DISALLOWED, FLEET_ENV, launchCommand, makeHome, modDirs, render, ROOT, shq, startProxy } from './lib'

const PROMPT = 'Reply with exactly: ok'

function die(msg: string): never {
  console.error(`check: ${msg}`)
  process.exit(2)
}

const args = process.argv.slice(2)
const version = args[0] ?? die('usage: bun harness/check.ts <version> [--model <alias>] [--out <dir>]')
const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'opus'
let bin: string
try {
  bin = binary(version)
} catch (err) {
  die(String((err as Error).message))
}

const proxy = startProxy()

// Interactive, in a tmux pane on a private socket: `-p` gets a different prompt and fewer tools.
const tmux = (...a: string[]) => Bun.spawnSync(['tmux', '-L', 'cc-check', '-f', '/dev/null', ...a]).stdout.toString()

async function until(what: string, ok: () => boolean, ms: number) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(500)) if (ok()) return
  throw new Error(`timed out waiting for ${what}`)
}

async function turn(run: string, pluginDirs: string[]) {
  const { home, work } = makeHome('cc-check')
  const cmd = launchCommand(bin, home,
    ['--model', model, '--disallowed-tools', DISALLOWED, ...pluginDirs.flatMap(d => ['--plugin-dir', d])],
    { port: proxy.port, env: FLEET_ENV })
  proxy.setRun(run)
  const pane = () => tmux('capture-pane', '-p', '-t', run)
  let out = ''
  try {
    tmux('new-session', '-d', '-s', run, '-x', '160', '-y', '50', '-c', work, `sh -c ${shq(cmd)}`)
    await until(`${run} prompt`, () => pane().includes('❯'), 60_000)
    tmux('send-keys', '-t', run, '-l', PROMPT)
    tmux('send-keys', '-t', run, 'Enter')
    await until(`${run} reply`, () => !!proxy.main(run) && /●\s+ok\b/i.test(pane()), 180_000)
  } catch (err) {
    out = String(err)
  } finally {
    out = `${out}\n${pane()}`
    tmux('kill-session', '-t', run)
    rmSync(home, { recursive: true, force: true })
  }
  return { out, replied: /●\s+ok\b/i.test(out), request: proxy.main(run), home }
}

const expose = join(ROOT, 'harness/expose')
const base = await turn('baseline', [expose])
const modded = await turn('modded', [expose, ...modDirs()])
proxy.stop()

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

const dir = args.includes('--out') ? args[args.indexOf('--out') + 1] : join(ROOT, 'versions', version)
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'baseline.md'), baseText)
writeFileSync(join(dir, 'modded.md'), modText)
const total = passed.length + failed.length
const record = { version, model, success: failed.length === 0, total, passed, failed, skipped: [] as string[] }
writeFileSync(join(dir, 'check.json'), JSON.stringify(record, null, 2) + '\n')
for (const f of failed) console.log(`FAIL ${f.id}: ${f.reason}`)
console.log(`${record.success ? 'PASS' : 'FAIL'} ${version}: ${passed.length}/${total} (stock ${baseText.length} chars, modded ${modText.length})`)
process.exit(record.success ? 0 : 1)
