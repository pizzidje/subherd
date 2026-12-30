import { describe, expect, test } from 'vitest'
import { callSignals } from '../src/feedback.js'
import { fingerprintOf, RunTracker, sumTokens } from '../src/tracker.js'
import type { LogRow } from '../src/types.js'
import { automatic, noTokens, prompt, response, results, uses } from './helpers.js'

const track = (...rows: LogRow[]) => { const t = new RunTracker(); rows.forEach((r) => t.push(r)); return t }
const handback = (at: number, id: string) => response(at, id, { ...uses(`h-${id}`, 'SubagentHandback'), texts: [`done ${id}`] })

test('an empty log has no rounds', () => {
  expect(track().rounds).toEqual([])
})
test('one message written as three rows counts once but keeps all its content', () => {
  const t = track(prompt(1), response(2, 'm', { texts: ['[[plan]] a | b'] }), response(3, 'm', uses('t1')), response(4, 'm', uses('t2')))
  expect(t.rounds[0]!.responses).toHaveLength(1)
  expect(t.rounds[0]!.checklist?.steps).toEqual(['a', 'b'])
  expect(t.rounds[0]!.toolCalls.map((c) => c.id)).toEqual(['t1', 't2'])
  expect(sumTokens(t.rounds)).toEqual({ ...noTokens, output: 10 })
})
test('responses without a message id are each counted', () => {
  expect(track(response(1, ''), response(2, '')).rounds[0]!.responses).toHaveLength(2)
})
test('the same tool use seen twice is one call', () => {
  expect(track(response(1, 'm', uses('t1')), response(2, 'm', uses('t1'))).rounds[0]!.toolCalls).toHaveLength(1)
})
test('a result closes its call and records errors; other calls stay open', () => {
  const t = track(response(1, 'a', uses('t1')), response(2, 'b', uses('t2')), { kind: 'tool-results', at: 5, results: [{ id: 't1', isError: true }] })
  expect(t.rounds[0]!.toolCalls[0]).toMatchObject({ startedAt: 1, endedAt: 5, isError: true })
  expect(t.rounds[0]!.toolCalls[1]!.endedAt).toBeUndefined()
})
test('a hand-back closes the round, and the next prompt opens a clean one', () => {
  const t = track(prompt(1), response(2, 'a', { texts: ['[[plan]] a | b'] }), handback(3, 'b'), results(4, 'h-b'))
  expect(t.rounds).toHaveLength(1)
  expect(t.rounds[0]).toMatchObject({ closedAt: 3, result: 'done b' })
  t.push(prompt(10, 'more'))
  expect(t.rounds).toHaveLength(2)
  expect(t.rounds[1]).toMatchObject({ index: 1, startedAt: 10, lastActivityAt: 10, toolCalls: [], responses: [] })
  expect(t.rounds[1]!.checklist).toBeUndefined()
  expect(t.rounds[1]!.closedAt).toBeUndefined()
})
test('a prompt while the agent is working does not start a new round', () => {
  expect(track(prompt(1), response(2, 'a', uses('t1')), prompt(3, 'reminder'), response(4, 'b')).rounds).toHaveLength(1)
})
test('without hand-backs, a final answer ends the round once the next request arrives', () => {
  const t = track(prompt(1), response(2, 'a', { stopReason: 'end_turn', texts: ['all done'] }))
  expect(t.rounds[0]!.closedAt).toBeUndefined()
  expect(t.rounds[0]!.result).toBe('all done')
  t.push(prompt(3)); expect(t.rounds).toHaveLength(2)
  expect(t.rounds[0]!.closedAt).toBe(2)
})
test('a message from Claude Code itself continues the round instead of starting one', () => {
  const t = track(prompt(1), response(2, 'a', { stopReason: 'end_turn' }), automatic(900), response(901, 'b', uses('t1')), handback(902, 'c'))
  expect(t.rounds).toHaveLength(1)
  expect(t.rounds[0]).toMatchObject({ closedAt: 902, result: 'done c' })
  t.push(prompt(950)); expect(t.rounds).toHaveLength(2)
})
test('any message after a hand-back starts a new round', () => {
  expect(track(prompt(1), handback(2, 'a'), automatic(3), response(4, 'b')).rounds).toHaveLength(2)
})
test('once a log uses hand-backs, a final answer no longer closes a round', () => {
  const t = track(prompt(1), handback(2, 'a'), prompt(3), response(4, 'b', { stopReason: 'end_turn' }))
  expect(t.rounds[1]!.closedAt).toBeUndefined()
})
test('work after a final answer without a new prompt reopens the round', () => {
  const t = track(prompt(1), response(2, 'a', { stopReason: 'end_turn' }), response(3, 'b', uses('t1')))
  expect(t.rounds).toHaveLength(1)
  expect(t.rounds[0]!.result).toBeUndefined()
  t.push(prompt(4)); expect(t.rounds).toHaveLength(1)
})
test('an API error counts only while it is the last response', () => {
  const t = track(response(1, 'a', { apiError: true }))
  expect(t.rounds[0]!.endedOnApiError).toBe(true)
  t.push(response(2, 'b')); expect(t.rounds[0]!.endedOnApiError).toBe(false)
})
test('an API error is not a final answer', () => {
  expect(track(prompt(1), response(2, 'a', { apiError: true, stopReason: 'end_turn' })).rounds[0]!.closedAt).toBeUndefined()
})
test('checklist lines count only in the agent\'s own messages', () => {
  const t = track(prompt(1, '[[plan]] x | y'), response(2, 'a', uses('t', 'Write', { content: '[[plan]] x | y' })))
  expect(t.rounds[0]!.checklist).toBeUndefined()
})
test('targets are file paths, or only the program name of a command', () => {
  const t = track(response(1, 'a', { toolUses: [
    { id: '1', name: 'Edit', input: { file_path: '/a/b.ts' } }, { id: '2', name: 'Bash', input: { command: ' npm test --token=x' } }, { id: '3', name: 'WebSearch', input: { query: 'q' } }] }))
  expect(t.rounds[0]!.toolCalls.map((c) => c.target)).toEqual(['/a/b.ts', 'npm', undefined])
})
test('identical inputs share a hash and different ones do not', () => {
  const [a, b, c] = track(response(1, 'a', { toolUses: [
    { id: '1', name: 'Bash', input: { command: 'x' } }, { id: '2', name: 'Bash', input: { command: 'x' } }, { id: '3', name: 'Bash', input: { command: 'y' } }] })).rounds[0]!.toolCalls
  expect(a!.inputHash).toBe(b!.inputHash); expect(a!.inputHash).not.toBe(c!.inputHash)
})
test('the words that Claude writes to a command do not make it another one, and all else does', () => {
  const hash = (name: string, input: Record<string, unknown>) => fingerprintOf({ name, input }), first = { command: 'npm test', description: 'Run the tests' }
  for (const name of ['Bash', 'PowerShell']) {
    expect(hash(name, { command: 'npm test', description: 'Try again' })).toBe(hash(name, first)); expect(hash(name, { command: 'npm test' })).toBe(hash(name, first))
    for (const other of [{ ...first, command: 'npm run test' }, { ...first, timeout: 5_000 }]) expect(hash(name, other)).not.toBe(hash(name, first))
  }
  // Another tool's description can be all that there is.
  for (const name of ['Agent', 'mcp__a__post']) expect(hash(name, { description: 'a' })).not.toBe(hash(name, { description: 'b' }))
  expect(track(response(1, 'a', uses('1', 'Bash', first))).rounds[0]!.toolCalls[0]!.inputHash).toBe(hash('Bash', first))
})
test('a command that fails three times with three descriptions is one failing command', () => {
  const ids = ['1', '2', '3'], t = track(prompt(1), ...ids.map((id) => response(2, `m${id}`, uses(id, 'Bash', { command: 'npm test', description: `Try ${id}` }))), { kind: 'tool-results', at: 3, results: ids.map((id) => ({ id, isError: true })) })
  expect(callSignals(t.rounds[0]!).map((s) => [s.signal, s.callIds])).toEqual([['command-failing', ids]])
})
test('the working folder is the first one seen', () => {
  expect(track({ ...prompt(1), cwd: '/one' }, { ...prompt(2), cwd: '/two' }).cwd).toBe('/one')
})
test('tokens add up over rounds', () => {
  expect(sumTokens(track(prompt(1), handback(2, 'a'), prompt(3), response(4, 'b'), response(5, 'b')).rounds).output).toBe(20)
})
test('settings placed before a command are skipped, since they can hold secrets', () => {
  const t = track(response(1, 'a', { toolUses: [
    { id: '1', name: 'Bash', input: { command: 'API_KEY=abc B="x y" npm test' } }, { id: '2', name: 'Bash', input: { command: 'TOKEN=abc' } }] }))
  expect(t.rounds[0]!.toolCalls.map((c) => c.target)).toEqual(['npm', undefined])
})
test('the final report comes from the hand-back message', () => {
  const t = track(prompt(1), response(2, 'a', { texts: ['handing back'], ...uses('h', 'SubagentHandback', { message: 'the report' }) }))
  expect(t.rounds[0]!.result).toBe('the report')
})
test('a request after a plain final answer starts a new round, also in logs that use hand-backs', () => {
  const t = track(prompt(1), handback(2, 'a'), prompt(3), response(4, 'b', { stopReason: 'end_turn' }), prompt(5))
  expect(t.rounds).toHaveLength(3)
  expect(t.rounds[1]!.closedAt).toBe(4)
})
test('a call that never got a result is settled once the agent moves on', () => {
  const t = track(prompt(1), response(2, 'a', uses('t1')), response(3, 'a', uses('t2')))
  expect(t.rounds[0]!.toolCalls.map((c) => c.endedAt)).toEqual([undefined, undefined])
  t.push(response(9, 'b')); expect(t.rounds[0]!.toolCalls.map((c) => c.endedAt)).toEqual([9, 9])
})
test('no target when the settings before a command are anything but plain', () => {
  const commands = ['TOKEN=$(printf s3cret) npm test', 'A="x\\"s3cret y" npm test', 'A=x\\ s3cret npm test', '$(echo s3cret)', 'A=`cat s3cret` npm']
  const t = track(response(1, 'a', { toolUses: commands.map((command, i) => ({ id: `${i}`, name: 'Bash', input: { command } })) }))
  expect(t.rounds[0]!.toolCalls.map((c) => c.target)).toEqual(commands.map(() => undefined))
})
test.each([
  ['mcp__b__computer', { action: 'left_click', action_summary: 'Opens the menu', text: 'SECRET' }, 'Opens the menu'], ['mcp__s__control', { action: 'read_screen', element: 'Sign in button' }, 'read screen Sign in button'],
  ['mcp__b__navigate', { url: `https://${['user:SECRET', 'example.com'].join('@')}/SECRET?key=SECRET` }, 'example.com'], ['mcp__b__find', { query: 'log out' }, 'log out'], ['mcp__a__post', { path: '/SECRET', body: 'SECRET' }, undefined],
  ['WebFetch', { url: 'https://example.com/SECRET' }, 'example.com'], ['WebFetch', { url: 'not an address SECRET' }, undefined], ['Bash', { command: 'x SECRET', description: ' Run\n the  tests ' }, 'Run the tests'], ['Bash', { description: 7 }, undefined],
])('what %s %j is about', (name, input, about) => expect(track(response(1, 'm', uses('t1', name, input))).rounds[0]!.toolCalls[0]!.about).toBe(about))

const note = (at: number, callId = 't1'): LogRow => ({ kind: 'note', at, callId })
const says = (at: number, id: string, ...texts: string[]) => response(at, id, { texts })
test('a note is kept on the current round, and the first one stays', () => {
  const t = track(prompt(1), response(2, 'a', uses('t1')), note(3), note(4, 't2'))
  expect(t.rounds).toHaveLength(1)
  expect(t.rounds[0]!.note).toEqual({ at: 3, callId: 't1' })
  expect(track(prompt(1), { kind: 'note', at: 2 }).rounds[0]!.note).toEqual({ at: 2 })
})
test('a note opens no round, closes none and changes no result', () => {
  expect(track(note(1)).rounds).toEqual([])
  const t = track(prompt(1), response(2, 'a', { stopReason: 'end_turn', texts: ['all done'] }), note(3))
  expect(t.rounds[0]).toMatchObject({ result: 'all done', lastActivityAt: 2 })
  expect(t.rounds[0]!.closedAt).toBeUndefined()
  t.push(prompt(4)); expect(t.rounds).toHaveLength(2)
  expect(track(prompt(1), handback(2, 'a'), note(3)).rounds).toHaveLength(1)
})
test('the last lesson of a round counts, from a message or the hand-back', () => {
  expect(track(says(1, 'a', '[[lesson]] one', '[[lesson]] two'), says(2, 'b', 'more')).rounds[0]!.lesson).toBe('two')
  expect(track(response(1, 'a', { texts: ['[[lesson]] said'], ...uses('h', 'SubagentHandback', { message: 'r\n[[lesson]] handed' }) })).rounds[0]!.lesson).toBe('handed')
  expect(track(prompt(1), handback(2, 'a'), prompt(3), says(4, 'b', '[[lesson]] later')).rounds.map((r) => r.lesson)).toEqual([undefined, 'later'])
})
test('a lesson line is not part of what was said, and is left out of the report where it stands outside code', () => {
  const report = 'Fixed.\n[[lesson]] Say how to build.\n```\n[[lesson]] in code\n```\n[[step 1/2]] x'
  const left = 'Fixed.\n```\n[[lesson]] in code\n```\n[[step 1/2]] x'
  const byMessage = track(response(1, 'a', { texts: [report], stopReason: 'end_turn' })).rounds[0]!
  expect(byMessage.result).toBe(left)
  // Both treat code blocks the same, or the report would not be recognised in what was said.
  expect(byMessage.said[0]!.text).toBe('Fixed.\n```\n[[lesson]] in code\n```')
  expect(track(response(1, 'a', uses('h', 'SubagentHandback', { message: report }))).rounds[0]!.result).toBe(left)
  expect(track(says(1, 'a', '[[lesson]] only')).rounds[0]!.said).toEqual([])
  expect(track(response(1, 'a', { texts: ['[[lesson]] only'], stopReason: 'end_turn' })).rounds[0]!.result).toBeUndefined()
})
test('a message with only the lesson leaves the report written before it', () => {
  const t = track(says(1, 'a', 'The report.'), response(2, 'b', { texts: ['[[lesson]] x\n'], stopReason: 'end_turn' }))
  expect(t.rounds[0]).toMatchObject({ result: 'The report.', lesson: 'x' })
})
test('a hand-back message with only the lesson leaves the report written before it', () => {
  const t = track(says(1, 'a', 'The report.'), response(2, 'b', uses('h', 'SubagentHandback', { message: '[[lesson]] x\n' })))
  expect(t.rounds[0]).toMatchObject({ result: 'The report.', lesson: 'x' })
})
test('a long task, message or description never ends in the middle of an emoji', () => {
  const long = (most: number) => `${'a'.repeat(most - 1)}🦊b`, cut = (most: number) => `${'a'.repeat(most - 1)}…`
  const [round] = track(prompt(0, long(5_000)), response(1, 'm1', { texts: [long(2_000)], ...uses('c1', 'Bash', { command: 'ls', description: long(200) }) })).rounds; expect([round!.request, round!.said[0]!.text, round!.toolCalls[0]!.about]).toEqual([cut(5_000), cut(2_000), cut(200)])
})

test('remembers on which step each call was made, also when the clock is set back', () => {
  const call = (at: number, id: string, ...texts: string[]) => response(at, id, { ...uses(id), texts })
  const t = track(prompt(1), call(2, 'c0', '[[plan]] a | b'), call(5, 'c1', '[[step 1/2]] a'), call(5, 'c2', '[[step 2/2]] b'), call(3, 'c3', '[[step 1/2]] a'), call(6, 'c4', '[[plan]] c | d'))
  expect(t.rounds[0]!.toolCalls.map((c) => c.step?.number)).toEqual([undefined, 1, 2, 1, undefined])
})
test('only the file tools of Claude Code show a file, and never an address, because it can hold a key', () => {
  const input = { file_path: 'https://files.example/x?Signature=SECRET' }
  const t = track(prompt(1), response(2, 'm', { toolUses: [{ id: 'u', name: 'mcp__s3__upload', input }, { id: 'x', name: 'Upload', input }, { id: 'y', name: 'Read', input }, { id: 'r', name: 'Read', input: { file_path: '/p/a.ts' } }] }))
  expect(t.rounds[0]!.toolCalls.map((c) => c.target)).toEqual([undefined, undefined, undefined, '/p/a.ts']); expect(JSON.stringify(t.rounds)).not.toContain('SECRET')
})

describe('an interruption', () => {
  const stop = (at: number): LogRow => ({ kind: 'interrupted', at }), began = (...rows: LogRow[]) => track(prompt(1), response(2, 'a', uses('t1')), ...rows).rounds.map((r) => r.interruptedAt)
  test('stays with its round, also when a result comes late', () => { expect(began(stop(5))).toEqual([5]); expect(began(stop(5), { kind: 'tool-results', at: 6, results: [{ id: 't1', isError: true }] })).toEqual([5]) })
  test('is over when the agent goes on, and a new request then opens a new round', () => { expect(began(stop(5), response(6, 'b'))).toEqual([undefined]); expect(began(stop(5), automatic(6))).toEqual([undefined]); expect(began(stop(5), prompt(6))).toEqual([5, undefined]) })
  test('after the report changes nothing, and alone it opens no round', () => { expect(began(handback(3, 'b'), stop(5))).toEqual([undefined]); expect(track(stop(1)).rounds).toEqual([]) })
})

test('an edit says how many lines it changes, if that is certain, and keeps none of them', () => {
  const lines = (name: string, input: object) => { const t = track(prompt(1), response(2, 'm', { toolUses: [{ id: 'e', name, input: { file_path: '/a.ts', ...input } }] })), call = t.rounds[0]!.toolCalls[0]!; expect(JSON.stringify(call)).not.toContain('SECRET'); return call.lines }
  expect(lines('Write', { content: 'SECRET\nb\n' })).toEqual({ added: 2, removed: 0 }); expect(lines('Write', { content: '' })).toBeUndefined(); expect(lines('Write', { content: 5 })).toBeUndefined()
  expect(lines('Edit', { old_string: 'a\nSECRET\nc', new_string: 'a\nb1\nb2\nc' })).toEqual({ added: 2, removed: 1 }); expect(lines('Edit', { old_string: 'a\na', new_string: 'a\na\na' })).toEqual({ added: 1, removed: 0 }); expect(lines('Edit', { old_string: 'SECRET', new_string: '' })).toEqual({ added: 0, removed: 1 })
  // In every place of the file, and nobody knows how many there are.
  expect(lines('Edit', { old_string: 'a', new_string: 'b', replace_all: true })).toBeUndefined(); expect(lines('Edit', { old_string: 'a', new_string: 'a\n' })).toBeUndefined(); expect(lines('Read', {})).toBeUndefined()
})
