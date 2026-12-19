import type { Register } from 'claude-code'

// CSV env lists. CLAUDE_CODE_DISABLED_SKILLS names any skill or command; CLAUDE_CODE_DISABLED_BUNDLED_SKILLS
// takes names or `*` for every built-in skill the model is offered; CLAUDE_CODE_PREFER_PROJECT_SKILLS
// names skills (or `*`) where a project's SKILL.md beats a personal one of the same name.
function csv(value: string | undefined): Set<string> {
  return new Set((value ?? '').split(',').map(s => s.trim()).filter(Boolean))
}

async function settings($: any) {
  return {
    disabled: csv(await $.env.get('CLAUDE_CODE_DISABLED_SKILLS')),
    bundled: csv(await $.env.get('CLAUDE_CODE_DISABLED_BUNDLED_SKILLS')),
    preferProject: csv(await $.env.get('CLAUDE_CODE_PREFER_PROJECT_SKILLS')),
  }
}

// `builtin` covers commands and bundled skills alike; a name is only ever checked here once it is
// known to be a skill (listed for the model, or called through the Skill tool).
async function isDisabledSkill($: any, name: string): Promise<boolean> {
  const { disabled, bundled } = await settings($)
  if (disabled.has(name) || bundled.has(name)) return true
  if (!bundled.has('*')) return false
  const commands: { name: string; source: string }[] = await $.command.list()
  return commands.some(c => c.name === name && c.source === 'builtin')
}

// Drops whole entries ("- name: ...", plus any continuation lines) from the skill listing text.
async function filterListing($: any, text: string): Promise<string> {
  const out: string[] = []
  let dropping = false
  for (const line of text.split('\n')) {
    const entry = line.match(/^- ([^:\s]+):/)
    if (entry) dropping = await isDisabledSkill($, entry[1])
    else if (line.trim() === '') dropping = false
    if (!dropping) out.push(line)
  }
  return out.join('\n')
}

async function projectSkillBody($: any, name: string): Promise<string | null> {
  const dir = `${await $.session.root()}/.claude/skills/${name}`
  if (!(await $.fs.exists(`${dir}/SKILL.md`))) return null
  const body = (await $.fs.read(`${dir}/SKILL.md`)).replace(/^---\n[\s\S]*?\n---\n/, '')
  return `Base directory for this skill: ${dir}\n\n${body}`
}

export const register: Register = on => {
  // CLAUDE_CODE_HIDDEN_AGENTS (CSV of agent types) leaves them out of the listing and refuses their dispatch.
  on('agent.offer', async ($, e, next) => {
    const hidden = csv(await $.env.get('CLAUDE_CODE_HIDDEN_AGENTS'))
    return hidden.has(e.agent) ? { isOffered: false } : next(e)
  })

  // Explore runs on sonnet unless the caller chose a model.
  on('agent.spawn', async ($, e, next) =>
    next(e.subagentType === 'Explore' && e.model === undefined ? { ...e, model: 'sonnet' } : e))

  on('skill.prompt', async ($, e, next) => {
    const r = await next(e)
    const { preferProject } = await settings($)
    if (e.source !== 'userSettings' || !(preferProject.has('*') || preferProject.has(e.skill))) return r
    const body = await projectSkillBody($, e.skill)
    return body ? { ...r, text: body } : r
  })

  on('prompt.attachment', { type: 'skill_listing' }, async ($, e, next) => {
    const r = await next(e)
    if (!r.text) return r
    const text = await filterListing($, r.text)
    // A listing with every entry filtered out would go out as a bare header.
    return /^- /m.test(text) ? { ...r, text } : { text: null }
  })

  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    const name = String((e as any).skill ?? '').replace(/^\//, '')
    if (await isDisabledSkill($, name)) return { deny: `The ${name} skill is disabled in this session.` }
    return next(e)
  })

  on('command.describe', async ($, e, next) => {
    const r = await next(e)
    const { disabled } = await settings($)
    return disabled.has(e.command) ? { ...r, isHidden: true } : r
  })
}
