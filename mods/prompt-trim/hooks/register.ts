import type { Register } from 'claude-code'
import { applyRules } from './rules'

// Context blocks the model never needs: the email is not load-bearing for work, and the static
// date goes stale across midnight while a UserPromptSubmit hook grounds every turn.
const DROPPED_BLOCKS = new Set(['userEmail', 'currentDate'])
const DROPPED_ATTACHMENTS = new Set(['date', 'todo_reminder'])

// Instruction file texts already in the context, so a nested copy loaded on Read is not sent twice.
const loadedInstructions = new Set<string>()

// Keeps the last copy of each text: the engine lists files farthest-first, so the last is nearest.
function nearestWins<T extends { content: string }>(files: readonly T[]): T[] {
  const lastIndex = new Map(files.map((f, i) => [f.content, i]))
  return files.filter((f, i) => lastIndex.get(f.content) === i)
}

export const register: Register = on => {
  // compose, not prompt.section: the shared-scope body (Harness and the like) never raises a section.
  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    const sections = r.sections.map(s => ({ ...s, text: applyRules(s.text) }))
    // A section the rules emptied, or cut down to its heading, would go out as noise.
    return { ...r, sections: sections.filter(s => s.text.trim() !== '' && !/^#[^\n]*$/.test(s.text.trim())) }
  })

  // CLAUDE_CODE_IMMEDIATE_TOOLS (CSV) keeps the named tools, MCP ones included, out from behind ToolSearch.
  on('tool.describe', async ($, e, next) => {
    const r = await next(e)
    const immediate = ((await $.env.get('CLAUDE_CODE_IMMEDIATE_TOOLS')) ?? '').split(',').map(s => s.trim())
    const description = applyRules(r.description)
    return immediate.includes(e.tool) ? { ...r, description, isDeferred: false } : { ...r, description }
  })

  on('prompt.context', async ($, e, next) => {
    const r = await next(e)
    const blocks = r.blocks.filter(b => !DROPPED_BLOCKS.has(b.name))
    if (!r.instructionFiles) return { ...r, blocks }
    const instructionFiles = nearestWins(r.instructionFiles)
    for (const f of instructionFiles) loadedInstructions.add(f.content.trim())
    return { ...r, blocks, instructionFiles }
  })

  on('prompt.attachment', async ($, e, next) => {
    if (DROPPED_ATTACHMENTS.has(e.type)) return { text: null }
    const r = await next(e)
    if (!r.text) return r
    if (e.type === 'nested_memory' && [...loadedInstructions].some(c => c && r.text!.includes(c))) return { text: null }
    // "<Event> hook success: " is harness plumbing around the hook's own output.
    const text = e.type === 'hook_success' ? r.text.replace(/^\w+ hook success: /, '') : r.text
    return { ...r, text: applyRules(text) }
  })
}
