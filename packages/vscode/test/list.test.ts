import { join } from 'node:path'
import { build } from 'esbuild'
import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, type Card, type Status } from '@subherd/engine/browser'
import { toBoard } from '../../engine/src/board.js'
import { round, runState, session, state } from '../../engine/test/states.js'
import { cardText, runningText } from '../../ui/src/card-text.js'
import { board, card, finished, NOW } from '../../ui/test/made-up.js'
import { listOf, looksOf, rowsOf, type Row } from '../src/list.js'

const MIN = 60_000, settings = DEFAULT_SETTINGS
const rows = (...projects: Parameters<typeof board>[0]) => rowsOf(board(projects), settings, NOW)
const row = (over: Partial<Card> = {}) => rows({ name: 'shop', running: [card(over)] })[0]!
const labels = (list: Row[]) => list.map((r) => r.label)
const long: Partial<Card> = { status: 'long-step', openCall: { name: 'Bash', startedAt: NOW - 12 * MIN } }
const many = (n: number) => Array.from({ length: n }, (_, i) => finished({ id: `f${i}` }))

test('an agent says how far it is and what it does', () => {
  expect(row()).toMatchObject({ kind: 'agent', runId: 'a1', label: 'my-bug-finder', description: '50% · Running tests', children: [] })
  expect(row({ progress: 0, step: { number: 1, of: 2 } }).description).toBe('Step 1 of 2 · Running tests'); expect(row({ step: { number: 2, of: 2 } }).tooltip).toContain('Working, 50%, step 2 of 2\n'); expect(row({ progress: 0 }).description).toBe('0% · Running tests'); expect(row({ progress: null, facts: '45 tool calls' }).description).toBe('Running tests · 45 tool calls')
})
test('a long step says since when, with a warning', () => { expect(row(long)).toMatchObject({ description: 'Bash, 12 min', icon: 'warning' }); expect(row(long).colour).toBeTruthy() })
test('each status has its own icon', () => {
  const all: Status[] = ['working', 'long-step', 'quiet', 'ended', 'failed', 'stopped', 'finished']; const icons = all.map((status) => row({ status }).icon)
  expect(new Set(icons).size).toBe(all.length); expect(icons.every(Boolean)).toBe(true)
  // Without one, VS Code gives some icons a colour of its own: blue for a pause, red for a stop.
  expect(all.filter((status) => !row({ status }).colour)).toEqual([])
})
test('screen readers get the whole card', () => { for (const c of [card(), card(long), finished({ status: 'failed' })]) expect(row(c).spoken).toBe(cardText(c, NOW).label) })
test('several projects are groups, a single one is not', () => {
  const two = rows({ name: 'shop', running: [card()] }, { name: 'site', running: [card({ id: 'b1', agentType: 'writer' })] })
  expect(two.map(({ kind, label, runId }) => ({ kind, label, runId }))).toEqual([{ kind: 'project', label: 'shop', runId: undefined }, { kind: 'project', label: 'site', runId: undefined }]); expect(two.map((p) => labels(p.children))).toEqual([['my-bug-finder'], ['writer']])
  expect(two[1]!.tooltip).toBe('/work/site'); expect(rows({ name: 'shop', running: [card()] })[0]!.kind).toBe('agent'); expect(rows()).toEqual([])
})
test('projects stay in place, whichever was active last', () => {
  const projects = ['/work/site', '/work/shop', '/work/étude', '/other/shop'].map((path) => ({ path, name: path.split('/').at(-1)!, sessions: [session(path, NOW, [runState(path)])] }))
  // The engine has the project with the newest activity first.
  const orders = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]].map((order) => rowsOf(toBoard({ ...state([]), projects: order.map((i) => projects[i]!) }, NOW), settings, NOW).map((r) => r.id))
  for (const ids of orders) expect(ids).toEqual(['project:/other/shop', 'project:/work/shop', 'project:/work/site', 'project:/work/étude'])
})
test('agents of a project stay in the order they started, whichever was active last', () => {
  const run = (id: string, startedAt: number, lastActivityAt: number) => runState(id, { round: round({ startedAt, lastActivityAt }) }), order = (...runs: ReturnType<typeof run>[]) => rowsOf(toBoard(state([session('s1', NOW, runs)]), NOW), settings, NOW).map((r) => r.runId)
  expect(order(run('c', 10, 90), run('b', 20, 80), run('a', 20, 70))).toEqual(['c', 'a', 'b']); expect(order(run('a', 20, 99), run('b', 20, 98), run('c', 10, 30))).toEqual(['c', 'a', 'b'])
})
test('finished agents stand in a group of their own, with the number of all of them', () => {
  const list = rows({ name: 'shop', running: [card()], finished: many(12), finishedCount: 15 }); expect(list.map((r) => r.kind)).toEqual(['agent', 'finished'])
  expect(list[1]).toMatchObject({ label: 'Finished (15)', spoken: 'Finished (15)', tooltip: '3 more in History' }); expect(list[1]!.children).toHaveLength(12); expect(rows({ name: 'shop', finished: many(2) })[0]!.tooltip).toBe('')
})
test('hidden built-in agents are left out everywhere, also from the numbers', () => {
  const b = board([{ name: 'shop', running: [card({ id: 'x', isBuiltIn: true }), card()], finished: [finished({ id: 'y', isBuiltIn: true }), finished({ id: 'z' })], finishedCount: 15 }, { name: 'site', running: [card({ id: 'w', isBuiltIn: true })] }])
  const list = rowsOf(b, { ...settings, hideBuiltIn: true }, NOW); expect(list.map((r) => r.runId ?? r.label)).toEqual(['a1', 'Finished (14)']); expect(list[1]!.children.map((r) => r.runId)).toEqual(['z']); expect(rowsOf(b, settings, NOW)).toHaveLength(2)
  expect(listOf({ connection: 'live', board: b, settings: { ...settings, hideBuiltIn: true } }, NOW).running).toBe(1); expect(listOf({ connection: 'live', board: b, settings }, NOW).running).toBe(3)
})
test('the badge counts the same agents as the header of the dashboard', () => {
  const b = board([{ name: 'shop', running: [card({ isBuiltIn: true }), card({ id: 'b' })] }, { name: 'site', running: [card({ id: 'c', isBuiltIn: true })] }])
  for (const [hideBuiltIn, n, hidden] of [[true, 1, ', 2 hidden'], [false, 3, '']] as const) { const s = { ...settings, hideBuiltIn }; expect(listOf({ connection: 'live', board: b, settings: s }, NOW).running).toBe(n); expect(runningText(b, s)).toEqual({ running: `Running ${n}`, hidden }) }
})
test('an agent that has just finished stays in its place for a moment, but not in the badge', () => {
  const b = board([{ name: 'shop', running: [card(), card({ id: 'b', status: 'finished', over: true, progress: 100, activity: '100% complete', endedAt: NOW })] }]), list = listOf({ connection: 'live', board: b, settings }, NOW)
  expect(list.rows.map((r) => [r.runId, r.icon, r.description])).toEqual([['a1', 'play', '50% · Running tests'], ['b', 'check', '100% complete']]); expect(list.running).toBe(1); expect(runningText(b, settings).running).toBe('Running 1')
  const hidden = (over: boolean) => listOf({ connection: 'live', board: board([{ name: 'shop', running: [card({ isBuiltIn: true, over })] }]), settings: { ...settings, hideBuiltIn: true } }, NOW).empty; expect([hidden(false), hidden(true)]).toEqual(['hidden', 'none'])
})
test('log text stays as it is, and endless text is cut', () => {
  expect(row({ agentType: '$(alert) **x**' }).label).toBe('$(alert) **x**')
  const long = 'x'.repeat(10_000), r = row({ agentType: long, activity: long, action: long }); expect(r.label).toBe(`${'x'.repeat(100)}…`); expect(r.description).toBe(`50% · ${'x'.repeat(100)}…`); expect(r.tooltip.length).toBeLessThan(500)
  const [, group] = rows({ name: long, running: [card()] }, { name: 'site', running: [card({ id: 'b' })] }); expect(group!.label).toHaveLength(101); expect(group!.spoken).toBe(group!.label); expect(group!.tooltip).toHaveLength(101); expect(group!.tooltip.endsWith('xx')).toBe(true)
})
test('tokens and running time are only in the tooltip, so they are no reason to draw again', () => {
  const { tooltip, label, description } = row(); expect(tooltip).toBe('my-bug-finder\nWorking, 50%\nRunning tests\n210k tokens, 9m 40s'); expect(label + description).not.toMatch(/210k|9m/)
  const b = board([{ name: 'shop', running: [card()] }]), looks = (c: Partial<Card>, now = NOW) => looksOf(rowsOf(board([{ name: 'shop', running: [card(c)] }]), settings, now)); expect(looksOf(rowsOf(b, settings, NOW + MIN))).toBe(looks({}))
  expect(looks({ roundTokens: { ...card().roundTokens, output: 900_000 } })).toBe(looks({})); expect(looks({ progress: 60 })).not.toBe(looks({})); expect(looks(long, NOW + 20_000)).toBe(looks(long)); expect(looks(long, NOW + MIN)).not.toBe(looks(long))
})
test('what only screen readers and the tooltip say is a reason to draw again, but not what changes all the time', () => {
  const looks = (over: Partial<Card>) => looksOf([row(over)]), plain = looks({})
  for (const over of [{ overLimit: 200_000 }, { rounds: 2 }, { planChanged: true }]) { expect(looks(over)).not.toBe(plain); expect(row(over).spoken).not.toBe(row().spoken) }
  expect(looks({ action: 'Read cart.ts', facts: '45 tool calls', roundTokens: { ...card().roundTokens, output: 900_000 }, startedAt: NOW - 5 * MIN })).toBe(plain)
})
test('text from a log cannot turn the text beside it around, or add a line to it', () => {
  const evil = row({ agentType: '\u202Eqa\u2066\nFailed', activity: 'Run\r\n\u2028it\u200F', action: '\u061Cone\ttwo' }); expect(evil).toMatchObject({ label: 'qa Failed', description: '50% · Run it' }); expect(evil.tooltip).toBe('qa Failed\nWorking, 50%\nRun it\none two\n210k tokens, 9m 40s'); expect(evil.spoken).toContain('qa Failed, working')
  const [, site] = rows({ name: 'a', running: [card()] }, { name: 'si\u202Ete\n', running: [card({ id: 'b' })] }); expect(site).toMatchObject({ label: 'site', spoken: 'site', tooltip: '/work/site' })
  expect(row({ agentType: '\u202E\n' }).label).toBe('unknown agent'); expect(row({ agentType: '\x1b[31mqa\x07' }).label).toBe('qa')
  const [, deep] = rows({ name: 'a', running: [card()] }, { name: `x/🦊${'b'.repeat(99)}`, running: [card({ id: 'b' })] }); expect(deep!.tooltip).toBe(`…${'b'.repeat(99)}`)
})
test.each(['مراجع الشيفرة', 'בודק קוד'])('the name %s can be read, and keeps its direction to itself', (name) => {
  const alone = `\u2068${name}\u2069`; expect(row({ agentType: name, activity: name, action: name })).toMatchObject({ label: alone, description: `50% · ${alone}`, tooltip: `${alone}\nWorking, 50%\n${alone}\n${alone}\n210k tokens, 9m 40s` })
  expect(row({ agentType: name }).spoken).toContain(name); expect(row({ ...long, openCall: { name, startedAt: NOW - 12 * MIN } }).description).toBe(`${alone}, 12 min`)
  const [one] = rows({ name, running: [card()] }, { name: 'a', running: [card({ id: 'b' })] }).reverse(); expect(one).toMatchObject({ label: alone, id: `project:/work/${name}` }); expect(row({ agentType: name.repeat(20) }).label).toMatch(/^\u2068.{100}…\u2069$/u)
})
test('a row keeps its ID while its run lives and when it ends, and no two rows share one', () => {
  const one = rows({ name: 'shop', running: [card()] })[0]!.id, over = rows({ name: 'shop', finished: [finished()] })[0]!; expect(row({ progress: 80, activity: 'Other', status: 'quiet' }).id).toBe(one); expect(over.children[0]!.id).toBe(one)
  const all = rows({ name: 'shop', running: [card({ id: '/work/shop' })], finished: many(2) }, { name: 'site', finished: [finished({ id: 'q' })] }), ids = all.flatMap(function every(r: Row): string[] { return [r.id, ...r.children.flatMap(every)] }); expect(new Set(ids).size).toBe(ids.length)
  expect(over.id).toBe(rows({ name: 'shop', running: [card({ id: 'n' })], finished: many(5) })[1]!.id)
})
test('the list says what is going on, and old numbers are never live', () => {
  const some = board([{ name: 'shop', running: [card()] }]), none = board([])
  expect(listOf({ connection: 'starting' }, NOW)).toEqual({ rows: [], running: 0, message: 'Reading your logs', empty: '' }); expect(listOf({ connection: 'restarting' }, NOW).message).toBe('Reading your logs')
  expect(listOf({ connection: 'live', board: some }, NOW)).toMatchObject({ running: 1, message: undefined, empty: '' }); expect(listOf({ connection: 'live', board: none }, NOW)).toEqual({ rows: [], running: 0, message: undefined, empty: 'none' })
  const old = listOf({ connection: 'restarting', board: some }, NOW); expect(old).toMatchObject({ running: 0, message: 'Reconnecting. These numbers may be out of date.', empty: '' }); expect(old.rows).toHaveLength(1); expect(listOf({ connection: 'restarting', board: none }, NOW).empty).toBe('')
  for (const b of [some, undefined]) expect(listOf({ connection: 'failed', board: b }, NOW)).toEqual({ rows: [], running: 0, message: undefined, empty: 'failed' })
})
test('an empty list tells hidden built-in agents from none', () => {
  const hidden = { ...settings, hideBuiltIn: true }, empty = (b: ReturnType<typeof board>, s = hidden) => listOf({ connection: 'live', board: b, settings: s }, NOW).empty, builtIn = card({ isBuiltIn: true })
  expect(empty(board([{ name: 'shop', running: [builtIn] }]))).toBe('hidden'); expect(empty(board([{ name: 'shop', running: [builtIn] }]), settings)).toBe(''); expect(empty(board([{ name: 'shop', finished: [finished({ isBuiltIn: true })] }]))).toBe('none'); expect(empty(board([]))).toBe('none')
  expect(empty(board([{ name: 'shop', running: [builtIn], finished: [finished()] }]))).toBe('')
})
test.each(["Session s1: can't read this log format", "Session s1: can't read some token counts, so totals are too low"])('with the problem %j it says so in fixed words, and never that nothing runs', (problem) => {
  const said = "Some logs can't be read. Open the dashboard for details.", of = (projects: Parameters<typeof board>[0], hideBuiltIn = false) => listOf({ connection: 'live', board: board(projects, { problems: [problem, 'Session \u202Eevil: 2'] }), settings: { ...settings, hideBuiltIn } }, NOW)
  expect(of([])).toEqual({ rows: [], running: 0, message: said, empty: '' }); expect(of([{ name: 'shop', finished: [finished()] }])).toMatchObject({ message: said, empty: '' })
  const some = of([{ name: 'shop', running: [card()] }]); expect(some).toMatchObject({ running: 1, message: said, empty: '' }); expect(some.rows).toHaveLength(1); expect(of([{ name: 'shop', running: [card({ isBuiltIn: true })] }], true)).toMatchObject({ message: said, empty: 'hidden' })
  // Old numbers matter more, and a list that stopped has a text of its own.
  const b = board([], { problems: [problem] }); expect(listOf({ connection: 'restarting', board: b }, NOW).message).toMatch(/^Reconnecting/); expect(listOf({ connection: 'failed', board: b }, NOW)).toMatchObject({ message: undefined, empty: 'failed' })
})
test('works without VS Code', async () => {
  const here = import.meta.dirname, { metafile } = await build({ entryPoints: [join(here, '../src/list.ts')], bundle: true, write: false, metafile: true, logLevel: 'silent', alias: { '@subherd/engine/browser': join(here, '../../engine/src/browser.ts'), '@subherd/host': join(here, '../../host/src') } })
  expect(Object.values(metafile.inputs).flatMap((f) => f.imports.map((i) => i.path)).filter((p) => p === 'vscode' || p.startsWith('node:'))).toEqual([])
})
test('no two rows have the same ID, also when two sessions have an agent of the same one, because VS Code may then show no list', () => {
  const ids = (list: Row[]): string[] => list.flatMap((r) => [r.id, ...ids(r.children)])
  const list = rows({ name: 'one', running: [card({ id: 'x' }), card({ id: 'x' }), card({ id: 'x 2' })], finished: [finished({ id: 'x' })] }, { name: 'two', running: [card({ id: 'x' })] })
  expect(new Set(ids(list)).size).toBe(ids(list).length); expect(ids(list)).toHaveLength(8)
  // The first one keeps its own, so that the selection stays, and each names its run.
  expect(list[0]!.children[0]!.id).toBe('run:x'); expect(list[0]!.children.map((r) => r.runId)).toEqual(['x', 'x', 'x 2', undefined]); expect(list[1]!.children[0]!.runId).toBe('x')
})
