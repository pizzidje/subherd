import { expect, test } from 'vitest'
import { feedbackFor, type CustomAgent, type Score, type Signal } from '../src/feedback.js'
import { DEFAULT_SETTINGS } from '../src/settings-shape.js'
import type { RunSummary } from '../src/summaries.js'
import type { RunState } from '../src/engine.js'
import { noTokens } from './helpers.js'
import { call, round, runState, session, state } from './states.js'

const DAY = 86_400_000, NOW = 100 * DAY
const tokens = (output: number) => ({ ...noTokens, output })
const past = (id: string, o: Partial<RunSummary> & { rounds_?: number; signals_?: Signal[] } = {}): RunSummary => {
  const { rounds_ = 1, signals_ = [], ...rest } = o; const endedAt = o.endedAt ?? NOW - DAY
  return { id, sessionId: 's', project: '/p', agentType: 'qa', title: 't', startedAt: endedAt - 1, endedAt, status: 'finished', tokens: tokens(10), signals: signals_.map((signal) => ({ signal, callIds: ['c1'] })),
    rounds: Array.from({ length: rounds_ }, () => ({ agentType: o.agentType ?? 'qa', endedAt, status: 'finished' as const, toolCalls: 1, durationMs: 1, tokens: 10 })), ...rest }
}
const custom = (name: string, addedAt = 0): CustomAgent => ({ name, addedAt })
const items = (o: { runs?: RunState[]; history?: RunSummary[]; scores?: Score[]; customAgents?: CustomAgent[]; settings?: object } = {}) =>
  feedbackFor({ state: state([session('s1', NOW, o.runs ?? [])]), history: o.history ?? [], scores: o.scores ?? [], customAgents: o.customAgents ?? [], settings: { ...DEFAULT_SETTINGS, ...o.settings }, now: NOW })
const failing = (n: number, id = 'r1', o: Partial<RunState> = {}) => runState(id, { round: round({ lastActivityAt: NOW, toolCalls: Array.from({ length: n }, (_, i) => call(`c${i}`, 'Bash', { inputHash: 'x', isError: true, endedAt: 1, about: 'Run the tests' })) }), ...o })
const labels = (list: ReturnType<typeof items>) => list.map((i) => [i.label, i.agentType])

test('a problem in a running agent says what happened, what to do and where', () => {
  const [item, ...rest] = items({ runs: [failing(3)] }); expect(rest).toEqual([])
  expect(item).toMatchObject({ label: 'This run', agentType: 'qa', what: '"Run the tests" failed 3 times.', evidence: [{ runId: 'r1', callIds: ['c0', 'c1', 'c2'] }] }); expect(item!.todo).toBeTruthy()
})
type Made = [path: string, ...runs: [id: string, startedAt: number][]]
/** Items about running agents, from projects in the order the engine gives them, each with this problem in every run. */
const live = (projects: Made[], settings: object = {}, problem: Partial<RunState> = {}) => feedbackFor({
  state: { ...state([]), projects: projects.map(([path, ...runs]) => ({ path, name: path.split('/').at(-1)!, sessions: runs.map(([id, startedAt]) => session(id, NOW, [{ ...failing(3, id, problem), round: { ...failing(3).round, startedAt } }])) })) },
  history: [], scores: [], customAgents: [], settings: { ...DEFAULT_SETTINGS, ...settings }, now: NOW,
})
const runsOf = (list: ReturnType<typeof live>) => list.map((i) => i.evidence[0]!.runId)
const many = (path: string, n: number): Made => [path, ...Array.from({ length: n }, (_, i): [string, number] => [`${path}${i}`, i])]
/** The IDs that `many` gives, from one to another. */
const ids = (path: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${path}${from + i}`)
test('items about running agents go by project, then by start, whichever was active last', () => {
  const site: Made = ['/work/site', ['s2', 20], ['s1', 10]], shop: Made = ['/work/shop', ['w', 5]], other: Made = ['/other/shop', ['o', 30]]
  for (const order of [[site, shop, other], [other, shop, site], [shop, site, other]]) expect(runsOf(live(order))).toEqual(['o', 'w', 's1', 's2'])
  expect(runsOf(live([['/work/site', ['s1', 10], ['s2', 20]]]))).toEqual(['s1', 's2'])
})
test('when there are too many items, every project gets its turn, newest run first, and the order stays', () => {
  const both = [...ids('/a', 15, 39), ...ids('/b', 15, 39)]
  expect(runsOf(live([many('/b', 40), many('/a', 40)]))).toEqual(both); expect(runsOf(live([many('/a', 40), many('/b', 40)]))).toEqual(both)
  expect(runsOf(live([many('/a', 60), many('/z', 1)]))).toEqual([...ids('/a', 11, 59), '/z0'])
})
test('when there are too many items, no run has a second one before every run of its project has its first', () => {
  const list = live([many('/a', 30)], { tokenLimit: 200_000 }, { tokens: tokens(500_000) }), whole = live([many('/a', 2)], { tokenLimit: 200_000 }, { tokens: tokens(500_000) })
  expect(runsOf(whole)).toEqual(['/a0', '/a0', '/a1', '/a1']); expect(runsOf(list)).toEqual([...ids('/a', 0, 9), ...ids('/a', 10, 29).flatMap((id) => [id, id])])
  expect(list.slice(0, 10).map((i) => i.what)).toEqual(Array(10).fill(whole[0]!.what)); expect(list.slice(10, 12).map((i) => i.what)).toEqual(whole.slice(0, 2).map((i) => i.what))
})
test('a dismissed item takes no place from another one', () => {
  const newest = live([many('/a', 60)]).at(-1)!; expect(runsOf(live([many('/a', 60)], { dismissed: [newest.id] }))).toEqual(ids('/a', 9, 58))
})
test('nothing about a run that is over, or about ordinary work', () => { expect(items({ runs: [failing(3, 'r', { status: 'finished' }), failing(2)] })).toEqual([]) })
test('one item per kind of problem, however many calls repeat', () => {
  const calls = ['a', 'b'].flatMap((h, k) => Array.from({ length: 4 + k }, (_, i) => call(`${h}${i}`, 'Grep', { inputHash: h, endedAt: 1, about: h })))
  const [item, ...rest] = items({ runs: [runState('r', { round: round({ lastActivityAt: NOW, toolCalls: calls }) })] }); expect(rest).toEqual([]); expect(item!.what).toBe('Did the same thing 5 times: Searching files for "b".'); expect(item!.evidence[0]!.callIds).toHaveLength(9)
})
test('stuck and heavy use are named in numbers', () => {
  const MIN = 60_000; const quiet = runState('q', { status: 'quiet', round: round({ startedAt: 1, lastActivityAt: NOW - 12 * MIN }) })
  const long = runState('l', { status: 'long-step', round: round({ startedAt: 2, lastActivityAt: NOW, toolCalls: [call('t', 'Bash', { startedAt: NOW - 15 * MIN, about: 'Build it' })] }) }); const heavy = runState('h', { round: round({ startedAt: 3, lastActivityAt: NOW }), tokens: tokens(500_000) })
  expect(items({ runs: [quiet, long, heavy], settings: { tokenLimit: 200_000 } }).map((i) => i.what)).toEqual(['Nothing has happened for 12 min.', '"Build it" has been running for 15 min.', 'Used 500k tokens, over your 200k limit.'])
})
test('ids stay the same until the count grows by another full threshold', () => {
  const id = (n: number) => items({ runs: [failing(n)] })[0]!.id; expect(id(4)).toBe(id(3)); expect(id(5)).toBe(id(3)); expect(id(6)).not.toBe(id(3))
  expect(items({ runs: [failing(5)], settings: { dismissed: [id(3)] } })).toEqual([]); expect(items({ runs: [failing(6)], settings: { dismissed: [id(3)] } })).toHaveLength(1)
})
test('the same problem in 3 runs of one agent points at its instructions', () => {
  const runs = (n: number, o = {}) => Array.from({ length: n }, (_, i) => past(`p${i}`, { signals_: ['rereading'], ...o }))
  expect(items({ history: runs(2) })).toEqual([]); const [item] = items({ history: runs(3) }); expect(item).toMatchObject({ label: 'Instructions', agentType: 'qa' }); expect(item!.what).toContain('3 runs'); expect(item!.evidence).toHaveLength(3); expect(item!.evidence[0]!.callIds).toEqual(['c1'])
  expect(items({ history: runs(3, { endedAt: NOW - 31 * DAY }) })).toEqual([]); expect(items({ history: [...runs(2), past('x', { agentType: 'other', signals_: ['rereading'] })] })).toEqual([])
})
test('heavy use in past runs is worked out from saved numbers', () => {
  const normal = Array.from({ length: 9 }, (_, i) => past(`n${i}`)), big = (n: number) => Array.from({ length: n }, (_, i) => { const p = past(`b${i}`); p.rounds[0]!.tokens = 30; return p })
  expect(items({ history: [...normal, ...big(2)] })).toEqual([]); expect(labels(items({ history: [...normal, ...big(3)] }))).toEqual([['Instructions', 'qa']])
  expect(labels(items({ history: Array.from({ length: 3 }, (_, i) => past(`o${i}`)), settings: { agentTokenLimits: { qa: 9 } } }))).toEqual([['Instructions', 'qa']])
})
test('follow-ups in more than half of at least 5 runs', () => {
  const runs = (follow: number, all: number) => Array.from({ length: all }, (_, i) => past(`p${i}`, { rounds_: i < follow ? 2 : 1 }))
  expect(items({ history: runs(4, 4) })).toEqual([]); expect(items({ history: runs(3, 6) })).toEqual([]); const [item] = items({ history: runs(3, 5) }); expect(item!.label).toBe('Instructions'); expect(item!.what).toContain('3 of its 5 runs')
})
test('3 scores averaging under 2.5 raise the question of keeping it, for custom agents only', () => {
  const scores = (values: number[], agentType = 'mine'): Score[] => values.map((value) => ({ agentType, value, from: 'rating' })), customAgents = [custom('mine', NOW)]
  expect(items({ scores: scores([1, 1]), customAgents })).toEqual([]); expect(items({ scores: scores([2, 2, 3.5]), customAgents })).toEqual([])
  const [item] = items({ scores: scores([1, 1, 5]), customAgents }); expect(item).toMatchObject({ label: 'Keep or discard', agentType: 'mine' }); expect(item!.what).toContain('2.3 of 5')
  expect(items({ scores: scores([1, 1, 1], 'Explore'), customAgents })).toEqual([])
})
test('rarely used: only with an old file and enough history', () => {
  const old = past('old', { agentType: 'other', endedAt: NOW - 40 * DAY }); const about = (history: RunSummary[], addedAt = 0) => labels(items({ history, customAgents: [custom('mine', addedAt)] }))
  expect(about([old])).toEqual([['Keep or discard', 'mine']]); expect(about([old, past('1', { agentType: 'mine' })])).toEqual([['Keep or discard', 'mine']])
  expect(about([old, past('1', { agentType: 'mine' }), past('2', { agentType: 'mine' })])).toEqual([]); expect(about([old], NOW - 29 * DAY)).toEqual([]); expect(about([past('new', { agentType: 'other' })])).toEqual([])
  expect(labels(feedbackFor({ state: state([session('s1', NOW, [runState('r', { meta: { agentType: 'mine' } as never }), runState('r2', { meta: { agentType: 'mine' } as never })])]), history: [old], scores: [], customAgents: [custom('mine')], settings: DEFAULT_SETTINGS, now: NOW }))).toEqual([])
})
test('advice suggests, and never says that something was removed', () => {
  const all = [...items({ runs: [failing(3)], history: [past('old', { endedAt: NOW - 40 * DAY }), ...Array.from({ length: 5 }, (_, i) => past(`p${i}`, { rounds_: 2, signals_: ['command-failing', 'repeating', 'rereading'] }))], customAgents: [custom('mine')], scores: [1, 1, 1].map((value) => ({ agentType: 'mine', value, from: 'lesson' as const })) })]
  expect(all.length).toBeGreaterThanOrEqual(7); for (const { what, todo } of all) expect(`${what} ${todo}`).not.toMatch(/removed|deleted|discarded|undefined|NaN/)
  expect(new Set(all.map((i) => i.id)).size).toBe(all.length); expect(all.map((i) => i.label)).toEqual([...all.map((i) => i.label)].sort((a, b) => ['This run', 'Instructions', 'Keep or discard'].indexOf(a) - ['This run', 'Instructions', 'Keep or discard'].indexOf(b)))
})
test('hostile names stay short and ids stay sendable', () => { const [item] = items({ runs: [failing(3, 'r', { meta: { agentType: 'x'.repeat(10_000) } as never })] }); expect(item!.id.length).toBeLessThanOrEqual(200); expect(item!.agentType.length).toBeLessThanOrEqual(201) })
test('nothing about a hidden built-in agent, whatever it is about, until it is shown again', () => {
  const builtIn = failing(3, 'b', { meta: { agentType: 'Explore', isBuiltIn: true } as never }), problem = (agentType: string, isBuiltIn: boolean) => Array.from({ length: 3 }, (_, i) => past(`${agentType}${i}`, { agentType, isBuiltIn, signals_: ['rereading'] }))
  const history = [...problem('Explore', true), ...problem('qa', false)]
  const about = (hideBuiltIn: boolean) => feedbackFor({ state: state([session('s1', NOW, [builtIn, failing(3)])]), history, scores: [], customAgents: [], settings: { ...DEFAULT_SETTINGS, hideBuiltIn }, now: NOW })
  const all = about(false); expect(all.map((i) => i.agentType).sort()).toEqual(['Explore', 'Explore', 'qa', 'qa']); expect(about(true)).toEqual(all.filter((i) => i.agentType === 'qa')); expect(about(false)).toEqual(all)
})
test('hidden agents take no place from others when there are too many items', () => {
  const s = state([session('s1', NOW, [failing(3, 'own'), ...Array.from({ length: 60 }, (_, i) => failing(3, `b${i}`, { meta: { isBuiltIn: true } as never, round: { ...failing(3).round, startedAt: 1 + i } }))])])
  const about = (hideBuiltIn: boolean) => feedbackFor({ state: s, history: [], scores: [], customAgents: [], settings: { ...DEFAULT_SETTINGS, hideBuiltIn }, now: NOW }).map((i) => i.evidence[0]!.runId); expect(about(false)).toHaveLength(50); expect(about(true)).toEqual(['own'])
})
test("runs of a hidden agent count neither for nor against an agent of the user's own with the same name", () => {
  const same = (id: string, isBuiltIn: boolean) => past(id, { agentType: 'Explore', isBuiltIn, signals_: ['stuck'] }), old = past('old', { agentType: 'other', endedAt: NOW - 40 * DAY }), hide = { hideBuiltIn: true }, customAgents = [custom('Explore')]
  expect(items({ history: [same('1', true), same('2', true), same('3', false)], settings: hide })).toEqual([])
  // Hiding only takes away: it is not called rarely used because of runs that are out of sight.
  const history = [old, same('1', true), same('2', true)]; expect(items({ history, customAgents })).toEqual([]); expect(items({ history, customAgents, settings: hide })).toEqual([])
})

const learned = (id: string, text: string, o: Partial<RunSummary> = {}) => past(id, { lesson: { text, callIds: [`call-${id}`] }, ...o })
test("a lesson is a suggestion for the agent's instructions, in the agent's words", () => {
  const [item, ...rest] = items({ history: [learned('r1', 'Say how to build.'), past('r2')] }); expect(rest).toEqual([])
  expect(item).toEqual({ id: expect.any(String), label: 'Instructions', agentType: 'qa', what: 'Say how to build.', todo: "If it is right, write it in your own words into the agent's instructions or the task you give it.", evidence: [{ runId: 'r1', callIds: ['call-r1'] }], fromAgent: true })
})
test('no suggestion from an old run or a hidden one', () => {
  expect(items({ history: [learned('r1', 'x', { endedAt: NOW - 31 * DAY })] })).toEqual([])
  expect(items({ history: [learned('r1', 'x', { isBuiltIn: true })], settings: { hideBuiltIn: true } })).toEqual([])
})
test('the same text from the same agent comes once, with up to 5 runs, and stays dismissed when it comes again', () => {
  const runs = Array.from({ length: 7 }, (_, i) => learned(`r${i}`, 'Same.', { endedAt: NOW - DAY + i }))
  const [item, ...rest] = items({ history: runs }); expect(rest).toEqual([]); expect(item!.evidence.map((e) => e.runId)).toEqual(['r6', 'r5', 'r4', 'r3', 'r2'])
  expect(items({ history: [...runs, learned('new', 'Same.', { endedAt: NOW })], settings: { dismissed: [item!.id] } })).toEqual([])
  expect(items({ history: [learned('a', 'Same.'), learned('b', 'Same.', { agentType: 'other' })] })).toHaveLength(2)
})
test('lessons are newest first, at most 20, after the counted advice, and a dismissed one takes no place', () => {
  const runs = Array.from({ length: 25 }, (_, i) => learned(`r${i}`, `Lesson ${i}.`, { endedAt: NOW - DAY + i, signals_: [] }))
  const list = items({ history: [...runs, ...Array.from({ length: 3 }, (_, i) => past(`s${i}`, { signals_: ['rereading'] }))] })
  expect(list[0]!.what).toContain('3 runs')
  expect(list.slice(1).map((i) => i.what)).toEqual(Array.from({ length: 20 }, (_, i) => `Lesson ${24 - i}.`))
  expect(items({ history: runs, settings: { dismissed: [list[1]!.id] } }).map((i) => i.what)).toEqual(Array.from({ length: 20 }, (_, i) => `Lesson ${23 - i}.`))
})

test('a dismissed lesson stays away when the oldest of its runs is gone, or got a follow-up', () => {
  const old = learned('old', 'Same.', { endedAt: NOW - 3 * DAY }), newer = learned('newer', 'Same.', { endedAt: NOW - 2 * DAY })
  const settings = { dismissed: [items({ history: [old, newer] })[0]!.id] }
  expect(items({ history: [newer], settings })).toEqual([])
  expect(items({ history: [{ ...old, endedAt: NOW }, newer], settings })).toEqual([])
})
