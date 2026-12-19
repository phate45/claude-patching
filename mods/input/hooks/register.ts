import type { Register } from 'claude-code'

// Each trigger matches case-insensitively anywhere in the prompt; its directive reaches the model
// as context after the prompt.
const DIRECTIVES: { trigger: RegExp; directive: string }[] = [
  {
    trigger: /\bfull send\b/i,
    directive:
      'Work autonomously toward the goal stated in this prompt until it is done. ' +
      'Make reasonable calls yourself and keep going without checking in. ' +
      'Stop to notify the user only for blockers you cannot resolve, ' +
      'unexpected issues, or anything destructive.',
  },
]

// CLAUDE_CODE_ABBREVIATIONS is a JSON object. A plain key matches the first token (split on
// space . , ;) and keeps the rest; a key starting with "/" is a regex over the whole prompt, its
// first capture group interpolated as $1. Plain keys win; invalid JSON expands nothing.
export function expand(text: string, json: string | undefined): string {
  let table: Record<string, string>
  try {
    table = JSON.parse(json ?? '{}')
  } catch {
    return text
  }
  const head = text.match(/^[^ .,;]+/)?.[0]
  if (head && !head.startsWith('/') && Object.hasOwn(table, head)) return table[head] + text.slice(head.length)
  for (const [key, value] of Object.entries(table)) {
    if (!key.startsWith('/')) continue
    const m = text.match(new RegExp(key.slice(1)))
    if (m) return value.replaceAll('$1', m[1] ?? '')
  }
  return text
}

export const register: Register = on => {
  on('prompt.submit', async ($, e, next) => {
    if (e.command) return next(e)
    const text = expand(e.text, await $.env.get('CLAUDE_CODE_ABBREVIATIONS'))
    const directives = DIRECTIVES.filter(d => d.trigger.test(text)).map(d => d.directive)
    return next({ ...e, text, context: directives.length ? [...(e.context ?? []), ...directives] : e.context })
  })
}
