import { expect, test } from 'vitest'
import { keepsFailing, type FailedCall } from '../src/note-rule.js'

const AT = '2026-01-01T00:00:00.000Z'
const asks = (text: string, more: object = {}) => JSON.stringify({ type: 'user', timestamp: AT, message: { content: text }, ...more })
const uses = (...calls: FailedCall[]) => JSON.stringify({ type: 'assistant', timestamp: AT, message: { id: `m-${calls[0]!.id}`, content: calls.map((c) => ({ type: 'tool_use', ...c })) } })
const ends = (id: string, failed: boolean) => JSON.stringify({ type: 'user', timestamp: AT, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: failed, content: 'made up' }] } })
const bash = (id: string, command = 'npm test', more: object = {}): FailedCall => ({ id, name: 'Bash', input: { command, ...more } })
const failed = (call: FailedCall) => [uses(call), ends(call.id, true)], worked = (call: FailedCall) => [uses(call), ends(call.id, false)]
/** Two failures of `npm test`, something in between, and then the third, which isn't in the log yet. */
const between = (...lines: string[]) => keepsFailing([asks('go'), ...failed(bash('1')), ...failed(bash('2')), ...lines], bash('3'))

test('three failures are enough and two are not, whether the log has the last one or not', () => {
  const two = [asks('go'), ...failed(bash('1')), ...failed(bash('2'))]
  expect(keepsFailing([], bash('1'))).toBe(false); expect(keepsFailing(two, bash('2'))).toBe(false); expect(keepsFailing(two.slice(0, 3), bash('2'))).toBe(false)
  expect(keepsFailing(two, bash('3'))).toBe(true); expect(keepsFailing([...two, uses(bash('3'))], bash('3'))).toBe(true); expect(keepsFailing([...two, ...failed(bash('3'))], bash('3'))).toBe(true)
  expect(keepsFailing([...two, ...failed(bash('3'))], bash('4'))).toBe(true)
})
test('three calls in one message count like three in a row', () => {
  const calls = ['1', '2', '3'].map((id) => bash(id)); expect(keepsFailing([asks('go'), uses(...calls), ends('1', true), ends('2', true)], calls[2]!)).toBe(true)
})
test('another description is the same call, another command or timeout is not', () => {
  const log = (more: object, command?: string) => [asks('go'), ...failed(bash('1', command, more)), ...failed(bash('2', command, more))]
  expect(keepsFailing(log({ description: 'Run' }), bash('3', 'npm test', { description: 'Again' }))).toBe(true)
  expect(keepsFailing(log({ timeout: 5 }), bash('3'))).toBe(false); expect(keepsFailing(log({}, 'npm run test'), bash('3'))).toBe(false)
})
test('another tool with the same input is another call', () => {
  const as = (id: string, name: string) => ({ ...bash(id), name }); expect(keepsFailing([...failed(as('1', 'PowerShell')), ...failed(as('2', 'PowerShell'))], bash('3'))).toBe(false)
  expect(keepsFailing([...failed(as('1', 'PowerShell')), ...failed(as('2', 'PowerShell'))], as('3', 'PowerShell'))).toBe(true)
})
test('a call that worked and may have changed something starts the count again', () => {
  for (const call of [{ id: 'x', name: 'Edit', input: { file_path: '/a.ts' } }, { id: 'x', name: 'Write', input: {} }, { id: 'x', name: 'mcp__a__look', input: {} }, bash('x', 'npm run build'), bash('x')]) expect(between(...worked(call)), JSON.stringify(call)).toBe(false)
  expect(keepsFailing([...failed(bash('1')), ...worked({ id: 'x', name: 'Edit', input: {} }), ...failed(bash('2')), ...failed(bash('3'))], bash('4'))).toBe(true)
})
test('one that failed changed nothing', () => { expect(between(...failed({ id: 'x', name: 'Edit', input: { file_path: '/a.ts' } }), ...failed(bash('y', 'npm run build')))).toBe(true) })
test('only looking does not start it again', () => {
  for (const name of ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'ToolSearch', 'TodoWrite']) expect(between(...worked({ id: 'x', name, input: {} })), name).toBe(true)
  expect(between(...worked(bash('x', 'ls')), ...worked({ id: 'y', name: 'Read', input: { file_path: '/a.ts' } }))).toBe(true)
})
test.each(['ls', ' ls -la /a ', 'cat a.ts | head -5', 'cd /a && git status', 'git log --pretty=%h -5; git  diff\ngit show HEAD', 'grep -rn x . || true', 'pwd;', 'sleep 5 && wc -l a | sort -u', 'git diff --stat', 'cat to-do.txt', 'rg x\r\n\r\ntree', 'echo done'])('only looks: %j', (command) => {
  for (const name of ['Bash', 'PowerShell']) expect(between(...worked({ id: 'x', name, input: { command } }))).toBe(true)
})
test.each(['cat a > b', 'cat a >> b', 'ls 2>&1', 'echo `rm a`', 'echo $(rm a)', 'ls && rm a', 'ls; npm i', 'cat a | tee b', 'ls\nrm a', 'git commit -m x', 'git', 'git -C /a status', 'git stash', 'lsof', 'cat-all', 'find . -delete', 'A=1 ls', './ls', 'sudo ls', 'sort -o a a', 'sort -ro a a', 'sort a --output a', 'sort "-o" a a', 'sort \\-o a a', "sort --'output'=a a", 'ls | sort -uo a', 'ls & rm a', 'ls &', 'ls &&& rm a', 'true & npm run build', 'git diff --output=a', 'uniq a b', 'uniq', 'cat <(rm a)', 'cat < a', 'tree -o a', 'rg --pre ./x y', 'rg --pre=./x y', 'rg --hostname-bin ./x y', 'echo (Remove-Item a)', 'ls (npm run build)', 'ls { rm a }', 'echo ${a:=b}', '', ' ', ';', undefined, 7])('may have changed something: %j', (command) => {
  expect(between(...worked({ id: 'x', name: 'Bash', input: { command } }))).toBe(false)
})
test('a follow-up starts it again, a message by Claude Code itself does not', () => {
  expect(between(asks('and now this'))).toBe(false); expect(between(asks('from the parent', { isMeta: true, origin: { kind: 'coordinator' } }))).toBe(false); expect(between(asks('a reminder', { isMeta: true }))).toBe(true)
})
test('damaged and foreign lines are skipped', () => { expect(between('', '{ broken', 'null', '[]', '{"type":"user"}', '\u0000', JSON.stringify({ type: 'attachment', timestamp: AT, message: { content: 'x' } }))).toBe(true) })
test('a result of a call that nobody knows may be of one that changed something, unless it failed', () => { expect(between(ends('unknown', false))).toBe(false); expect(between(ends('unknown', true))).toBe(true) })
test('a call that is written twice counts once', () => { expect(keepsFailing([...failed(bash('1')), ...failed(bash('1')), ends('1', true)], bash('2'))).toBe(false) })
test('an answer that is missing or half written may be of a call that changed something', () => {
  const edit = { id: 'x', name: 'Edit', input: { file_path: '/a.ts' } }, third = bash('3'), log = [asks('go'), ...failed(bash('1')), ...failed(bash('2'))]
  // The edit was sent together with the third run of the tests.
  expect(keepsFailing([...log, uses(edit, third)], third)).toBe(false); expect(keepsFailing([...log, uses(third, edit), ends('3', true)], third)).toBe(false); expect(between(uses(edit), ends('x', false).slice(0, -9))).toBe(false)
  expect(keepsFailing([...log, uses(edit, third), ends('x', true)], third)).toBe(true)
  for (const looks of [{ id: 'x', name: 'Read', input: {} }, bash('x', 'git status')]) expect(keepsFailing([...log, uses(looks, third)], third)).toBe(true)
})
test('identical calls side by side get a note, also when none of them has an answer in the log', () => {
  const calls = ['3', '4', '5'].map((id) => bash(id, 'npm test', { description: `Try ${id}` })); expect(keepsFailing([asks('go'), ...failed(bash('1')), ...failed(bash('2')), uses(...calls)], calls[1]!)).toBe(true)
})
test('a row that is written twice changes nothing', () => {
  const edit = { id: 'x', name: 'Edit', input: {} }, read = { id: 'y', name: 'Read', input: {} }
  expect(keepsFailing([...worked(edit), ...failed(bash('1')), ...failed(bash('2')), ...worked(edit), uses(edit)], bash('3'))).toBe(true); expect(between(...worked(read), ...worked(read))).toBe(true)
})
test('a call that was broken off before a follow-up does not wait for ever', () => {
  const edit = { id: 'x', name: 'Edit', input: {} }, stopped = asks('[Request interrupted by user]')
  expect(keepsFailing([asks('go'), uses(edit), stopped, asks('and now this'), ...failed(bash('1')), ...failed(bash('2'))], bash('3'))).toBe(true)
  expect(keepsFailing([asks('go'), uses(edit), stopped, ...failed(bash('1')), ...failed(bash('2'))], bash('3'))).toBe(false)
})
test('when the same call worked in between the count starts again, also when it only looks', () => {
  const ls = (id: string) => bash(id, 'ls /a'); expect(keepsFailing([...failed(ls('1')), ...failed(ls('2')), ...worked(ls('x'))], ls('3'))).toBe(false); expect(keepsFailing([...failed(ls('1')), ...failed(ls('2')), ...worked(bash('x', 'ls /b'))], ls('3'))).toBe(true)
})
