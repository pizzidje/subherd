import { expect, test } from 'vitest'
import { roundsOf, scoreRun } from '../trial/score.mjs'

const at = (toolCallsBefore: number, text: string) => ({ text, toolCallsBefore })

test('a complete run is usable', () => {
  expect(scoreRun([at(0, '[[plan]] Read | Fix | Check\n[[step 1/3]] Read'), at(2, '[[step 2/3]] Fix'), at(4, 'Now:\n[[step 3/3]] Check')]).usable).toBe(true)
})
test('no plan', () => {
  expect(scoreRun([at(0, 'I will read the file.')])).toEqual({ usable: false, reason: 'no plan' })
})
test('a plan with one step or more than eight is not a usable size', () => {
  expect(scoreRun([at(0, '[[plan]] Do it\n[[step 1/1]] Do it')]).reason).toBe('plan size')
  expect(scoreRun([at(0, '[[plan]] a|b|c|d|e|f|g|h|i')]).reason).toBe('plan size')
})
test('most steps never marked', () => {
  expect(scoreRun([at(0, '[[plan]] a | b | c | d | e\n[[step 1/5]] a')])).toEqual({ usable: false, reason: 'steps missing' })
})
test('every step marked only at the end', () => {
  expect(scoreRun([at(0, '[[plan]] a | b'), at(6, '[[step 1/2]] a\n[[step 2/2]] b')])).toEqual({ usable: false, reason: 'marked late' })
})

const row = (type: string, content: unknown, o: object = {}) => JSON.stringify({ type, message: { content }, ...o })
const step = (text: string, id: string, name = 'Bash') => row('assistant', [{ type: 'text', text }, { type: 'tool_use', id, name }])
const followUp = row('user', 'more', { isMeta: true, origin: { kind: 'coordinator' } })
test('a follow-up starts a new round, whether or not the agent used a hand-back', () => {
  for (const end of [row('assistant', [{ type: 'text', text: 'done' }]), step('done', 'h', 'SubagentHandback')]) {
    const rounds = roundsOf([row('user', 'go'), step('[[plan]] a | b', '1'), step('x', '2'), end, followUp, step('[[plan]] c | d\n[[step 1/2]] c', '3')].join('\n'))
    expect(rounds.map((r) => r.tools)).toEqual([2, 1])
    expect(rounds[1]!.texts[0]!.toolCallsBefore).toBe(0)
  }
})
test('messages from Claude Code itself and tool results stay in the same round', () => {
  expect(roundsOf([row('user', 'go'), step('x', '1'), row('user', [{ type: 'tool_result' }]), row('user', 'cut off', { isMeta: true }), step('y', '2')].join('\n'))).toHaveLength(1)
})
