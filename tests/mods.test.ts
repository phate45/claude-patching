import { expect, test } from 'bun:test'
import { expand } from '../mods/input/hooks/register'
import { applyRules, RULES } from '../mods/prompt-trim/hooks/rules'

const ABBR = JSON.stringify({ gs: 'git status', port: 'Port it over.', '/^rw (\\d+)$': 'Review MR $1 for me, please.' })

test('abbreviation: exact first token keeps the rest', () => expect(expand('gs .', ABBR)).toBe('git status .'))
test('abbreviation: whole prompt', () => expect(expand('port', ABBR)).toBe('Port it over.'))
test('abbreviation: regex key interpolates $1', () => expect(expand('rw 42', ABBR)).toBe('Review MR 42 for me, please.'))
test('abbreviation: no match, invalid JSON and unset pass through', () => {
  expect(expand('gsx', ABBR)).toBe('gsx')
  expect(expand('gs', '{nope')).toBe('gs')
  expect(expand('gs', undefined)).toBe('gs')
})

test('rules: ids are unique', () => expect(new Set(RULES.map(r => r.id)).size).toBe(RULES.length))
test('rules: applying twice changes nothing more', () => {
  const stock = RULES.map(r => (typeof r.find === 'string' ? r.find : '')).join('\n')
  expect(applyRules(applyRules(stock))).toBe(applyRules(stock))
})
