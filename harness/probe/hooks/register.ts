import type { Register } from 'claude-code'

// Kit only: every hook below passes its event through unchanged and dumps what it saw to
// /tmp/cc-probe/<seq>-<event>.json. Load it with `--plugin-dir harness/probe` through
// `just kit run`; to try a rewrite, edit the hook in place, look, then revert.
const DIR = '/tmp/cc-probe'
let seq = 0

async function dump($: any, kind: string, data: unknown) {
  const n = String(++seq).padStart(4, '0')
  await $.fs.write(`${DIR}/${n}-${kind}.json`, JSON.stringify(data, null, 2))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    await dump($, 'session.start', { e, commands: await $.command.list() })
    return r
  })

  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    await dump($, 'prompt.compose', { traits: e.traits, sections: r.sections.map(s => ({ id: s.id, scope: s.scope, text: s.text })) })
    return r
  })

  on('prompt.context', async ($, e, next) => {
    const r = await next(e)
    await dump($, 'prompt.context', { blocks: r.blocks, instructionFiles: r.instructionFiles ?? null })
    return r
  })

  on('prompt.attachment', async ($, e, next) => {
    const r = await next(e)
    await dump($, `prompt.attachment-${e.type}`, { type: e.type, origin: e.origin, text: r.text })
    return r
  })

  on('prompt.submit', async ($, e, next) => {
    await dump($, 'prompt.submit', { text: e.text, origin: e.origin, command: e.command ?? null })
    return next(e)
  })

  on('tool.describe', async ($, e, next) => {
    const r = await next(e)
    await dump($, `tool.describe-${e.tool}`, { tool: e.tool, isDeferred: r.isDeferred ?? null, description: r.description })
    return r
  })

  on('agent.offer', async ($, e, next) => {
    await dump($, `agent.offer-${e.agent}`, { agent: e.agent, source: e.source })
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    await dump($, 'agent.spawn', { subagentType: e.subagentType, model: e.model ?? null })
    return next(e)
  })

  on('skill.prompt', async ($, e, next) => {
    await dump($, `skill.prompt-${e.skill}`, { skill: e.skill, source: e.source, text: e.text })
    return next(e)
  })
}
