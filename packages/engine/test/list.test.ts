import { expect, test } from 'vitest'
import type { EngineState, RunState } from '../src/index.js'
import { renderList } from '../src/list.js'
import { STATUS_WORD, type Status } from '../src/status.js'
import { noTokens } from './helpers.js'

const NOW = 10_000_000
const run = (id: string, o: Partial<RunState> = {}, startedAt = NOW - 60_000, lastActivityAt = NOW): RunState => ({
  id, sessionId: 's', meta: { agentType: id, isBuiltIn: false, description: 'private title', finished: false, stoppedByUser: false, updatedAt: 0 },
  status: 'working', progress: null, roundCount: 1, tokens: { ...noTokens, output: 84_210 }, roundTokens: { ...noTokens, output: 84_210 }, usual: null,
  round: { index: 0, startedAt, lastActivityAt, toolCalls: [], responses: [], endedOnApiError: false }, ...o,
})
const state = (runs: RunState[], problems: string[] = []): EngineState =>
  ({ problems, projects: [{ path: '/w/app', name: 'app', sessions: [{ id: 's', lastActivityAt: NOW, ownTokens: noTokens, totalTokens: noTokens, runs }] }] })

test('shows name, status, percentage, tokens and time, but no titles', () => {
  const text = renderList(state([run('qa', { progress: 25 })]), NOW).join('\n')
  for (const part of ['app', 'qa', 'Working', '25%', '84k', '1m 0s']) expect(text).toContain(part)
  expect(text).not.toContain('private')
  expect(text).toMatch(/at least/)
  expect(text).not.toMatch(/\$|price|cost/i)
})
test('with several rounds the tokens are those of the current one, like calls and time, and none of the whole run', () => {
  const line = renderList(state([run('qa', { roundCount: 2, roundTokens: { ...noTokens, output: 12_000 } })]), NOW)[1]!
  expect(line).toContain('12k'); expect(line).not.toContain('84k'); expect(line).toMatch(/1m 0s$/)
})
test('running agents come first, and stay when the list is cut to fit', () => {
  const old = Array.from({ length: 30 }, (_, i) => run(`old${i}`, { status: 'finished', progress: 100 }, 0, NOW - i))
  const lines = renderList(state([...old, run('busy', {}, 0, NOW - 90_000)]), NOW, 10)
  expect(lines.length).toBeLessThanOrEqual(10)
  expect(lines[1]).toContain('busy')
  expect(lines.join('\n')).toMatch(/and \d+ more/)
})
test('a finished agent keeps its final time', () => {
  const r = run('a', { status: 'finished' }); r.round.closedAt = r.round.startedAt + 20_000
  expect(renderList(state([r]), NOW + 999_999).join('\n')).toContain('20s')
})
test('terminal commands hidden in names are removed', () => {
  expect(renderList(state([run('\x1b[31mred\x07')], ['\x1b[2Jbad']), NOW).join('')).not.toMatch(/[\x00-\x1f\x7f-\x9f]/)
})
test('signs that turn the reading direction or start a new line are removed from names', () => {
  const lines = renderList({ ...state([run('a\u202eb\u2066c\u200fd\u2028e\u2029f')], ['x\u202ey']) }, NOW)
  expect(lines[1]).toMatch(/^ {2}abcdef {2,}Working/); expect(lines).toContain('Problem: xy')
  expect(renderList({ problems: [], projects: [{ ...state([run('a')]).projects[0]!, name: 'sh\u2067op' }] }, NOW)[0]).toBe('shop')
})
test('a long name is cut, but never in the middle of an emoji', () => {
  for (const [name, shown] of [[`${'a'.repeat(25)}🦊b`, 'a'.repeat(25)], [`${'a'.repeat(24)}🦊b`, `${'a'.repeat(24)}🦊`], ['b'.repeat(40), 'b'.repeat(26)]] as const) expect(renderList(state([run(name)]), NOW)[1]).toBe(`  ${shown.padEnd(27)} Working      -- ${renderList(state([run('x')]), NOW)[1]!.split('-- ')[1]}`)
})
test('each status has the same words as on the cards', () => {
  for (const [status, words] of Object.entries(STATUS_WORD)) expect(renderList(state([run('a', { status: status as Status })]), NOW)[1]).toMatch(new RegExp(`^ {2}a +${words} +--`))
  expect(STATUS_WORD['long-step']).toBe('Long step')
})
test('says so when there is nothing to show', () => {
  expect(renderList({ projects: [], problems: [] }, NOW).join()).toMatch(/No subagents/)
})
