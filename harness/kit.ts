// Experiment kit for writing and fixing mods: run a pristine binary hermetically (optionally as the
// fleet launches it, optionally captured), or summarise the mods API.
//
//   bun harness/kit.ts run <version> [--fleet] [--capture <dir>] [--cwd <dir>] [-- <claude args>]
//       --fleet    wclaude's env, disallowed tools and every mod in mods/
//       --capture  proxy all requests into <dir>/NNN.json and render the first main one to <dir>/main.md
//       --cwd      run in this dir (trusted) instead of <home>/work
//     The throwaway HOME is kept and printed, so its config and transcripts can be read afterwards.
//     Interactive runs need a terminal; from an agent, start it in tmux.
//
//   bun harness/kit.ts api <noun,noun,...> [--full] [declarations.d.ts]
//       One summary line per `$.noun.method`. Without a path it reads the declarations a check
//       wrote into mods/ (the API of the version last run).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { binary, DISALLOWED, FLEET_ENV, launchCommand, makeHome, modDirs, render, ROOT, startProxy } from './lib'

const REDACTED = new Set(['authorization', 'x-api-key', 'cookie'])

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

async function run(args: string[]) {
  const dash = args.indexOf('--')
  const own = dash >= 0 ? args.slice(0, dash) : args
  // A relative --plugin-dir means the caller's dir, not the throwaway one CC runs in.
  const passthrough = (dash >= 0 ? args.slice(dash + 1) : [])
    .map((a, i, all) => (all[i - 1] === '--plugin-dir' ? resolve(a) : a))
  const [version] = own
  if (!version) throw new Error('usage: kit.ts run <version> [--fleet] [--capture <dir>] [--cwd <dir>] [-- <claude args>]')
  const bin = binary(version)
  const fleet = own.includes('--fleet')
  const captureDir = option(own, '--capture')
  const { home, work } = makeHome('cc-kit', option(own, '--cwd'))
  const proxy = captureDir ? startProxy() : undefined
  // The caller's args go first: --disallowed-tools is variadic and would swallow what follows it.
  const claudeArgs = fleet
    ? [...passthrough, '--disallowed-tools', DISALLOWED, ...modDirs().flatMap(d => ['--plugin-dir', d])]
    : passthrough
  console.error(`kit: HOME=${home} cwd=${work}`)
  const child = Bun.spawn(['sh', '-c', launchCommand(bin, home, claudeArgs, { port: proxy?.port, env: fleet ? FLEET_ENV : {} })], {
    cwd: work, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit',
  })
  const code = await child.exited
  if (proxy && captureDir) {
    proxy.stop()
    mkdirSync(captureDir, { recursive: true })
    proxy.captured.forEach((c, i) => {
      const headers = Object.fromEntries(Object.entries(c.headers).map(([k, v]) => [k, REDACTED.has(k) ? '***' : v]))
      writeFileSync(join(captureDir, `${String(i + 1).padStart(3, '0')}.json`), JSON.stringify({ headers, body: c.body }, null, 2))
    })
    const main = proxy.main('')
    if (main) writeFileSync(join(captureDir, 'main.md'), render(main, home))
    console.error(`kit: ${proxy.captured.length} requests in ${captureDir}${main ? ', main.md rendered' : ''}`)
  }
  process.exit(code)
}

function api(args: string[]) {
  const [nouns, ...rest] = args
  if (!nouns) throw new Error('usage: kit.ts api <noun,noun,...> [--full] [declarations.d.ts]')
  const full = rest.includes('--full')
  const file = rest.find(a => a !== '--full')
    ?? readdirSync(join(ROOT, 'mods')).map(m => join(ROOT, 'mods', m, '.claude-plugin/types/claude-code/index.d.ts')).find(existsSync)
  if (!file) throw new Error('no declarations in mods/*/.claude-plugin/types; run `just check` once, or pass a path')
  const want = new Set(nouns.split(','))
  const lines = readFileSync(file, 'utf8').split('\n')
  const start = lines.findIndex(l => /export interface CoreEngineInterface/.test(l))
  let noun: string | null = null
  let doc: string[] = []
  let inDoc = false
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]
    if (/^  \}/.test(l)) break
    if (/^\s*\/\*\*/.test(l)) { inDoc = true; doc = [] }
    if (inDoc) {
      doc.push(l.replace(/^\s*\/?\*+\/?\s?/, ''))
      if (/\*\//.test(l)) inDoc = false
      continue
    }
    const n = l.match(/^ {6}(\w+)\??: \{/)
    if (n) { noun = n[1]; doc = []; continue }
    const m = l.match(/^ {10}(\w+)\??:/)
    if (m && noun && want.has(noun)) {
      const text = doc.join(' ').replace(/\s+/g, ' ').trim()
      console.log(`### ${noun}.${m[1]} (${file}:${i + 1})\n${full ? text : text.split(/ @(param|returns|example|remarks)/)[0]}\n`)
      doc = []
    }
  }
}

const [command, ...rest] = process.argv.slice(2)
try {
  if (command === 'run') await run(rest)
  else if (command === 'api') api(rest)
  else throw new Error('usage: kit.ts run|api ... (see the header of harness/kit.ts)')
} catch (err) {
  console.error(`kit: ${(err as Error).message}`)
  process.exit(2)
}
