import { describe, expect, test } from 'vitest'
import { toBoard } from '../src/board.js'
import { DEFAULT_SETTINGS } from '../src/settings-shape.js'
import { call, round, runState, session, state } from './states.js'

const HOUR = 3_600_000, NOW = 100 * HOUR
const done = (id: string, at: number) => runState(id, { status: 'finished', progress: 100, round: round({ startedAt: at - 10, lastActivityAt: at, closedAt: at, result: 'SECRET report' }) })

test('sessions of one project share a group, running agents first and oldest first', () => {
  const board = toBoard(state([
    session('s1', NOW, [runState('new', { round: round({ startedAt: 50 }) }), done('d1', NOW - 5)]),
    session('s2', NOW, [runState('old', { round: round({ startedAt: 10 }) })]),
  ]), NOW)
  expect(board.projects).toHaveLength(1)
  expect(board.projects[0]!.running.map((c) => c.id)).toEqual(['old', 'new'])
  expect(board.projects[0]!.finished.map((c) => c.id)).toEqual(['d1'])
  expect(board.runningCount).toBe(2)
})
const at = (path: string, lastActivityAt: number, name = path.split('/').at(-1)!) => ({ path, name, sessions: [session(path, lastActivityAt, [runState(path)])] })
/** The paths on the board, from a state that has the newest project first, as the engine gives it. */
const places = (...projects: ReturnType<typeof at>[]) =>
  toBoard({ ...state([]), projects: projects.sort((a, b) => b.sessions[0]!.lastActivityAt - a.sessions[0]!.lastActivityAt) }, NOW).projects.map((p) => p.path)
test('projects go by name, then by path, and activity does not move them', () => {
  const order = ['/other/shop', '/work/shop', '/work/site', '/work/étude']
  for (const newest of order) expect(places(...order.map((path, i) => at(path, path === newest ? NOW : NOW - 10 - i)))).toEqual(order)
})
test('a new project goes to its place, and the others keep their order', () => {
  const old = [at('/work/site', NOW - 1), at('/work/app', NOW - 2)]; expect(places(...old)).toEqual(['/work/app', '/work/site']); expect(places(...old, at('/work/shop', NOW))).toEqual(['/work/app', '/work/shop', '/work/site'])
})
test('names that look the same because they are cut go by path', () => {
  const long = 'x'.repeat(200); expect(places(at('/b', NOW, `${long}a`), at('/a', NOW - 1, `${long}b`))).toEqual(['/a', '/b'])
})
test('shows the 12 most recent finished agents and counts the rest', () => {
  const { finished, finishedCount } = toBoard(state([session('s1', NOW, Array.from({ length: 15 }, (_, i) => done(`d${i}`, NOW - 1000 + i)))]), NOW).projects[0]!
  expect(finished.map((c) => c.id)).toEqual(Array.from({ length: 12 }, (_, i) => `d${14 - i}`))
  expect(finishedCount).toBe(15)
})
test('finished agents leave 12 hours after the session went quiet, and an empty project leaves too', () => {
  expect(toBoard(state([session('s1', NOW - 13 * HOUR, [done('d1', NOW - 13 * HOUR)])]), NOW).projects).toEqual([])
  expect(toBoard(state([session('s1', NOW - 11 * HOUR, [done('d1', NOW - 20 * HOUR)])]), NOW).projects[0]!.finishedCount).toBe(1)
})
test('a card carries what the screen needs', () => {
  const checklist = { steps: ['a', 'b'], current: 2, revised: true }
  const run = runState('a', { progress: 50, roundCount: 3, parentRunId: 'p', round: round({ startedAt: 5, checklist, toolCalls: [call('1', 'Bash', { target: 'npm', startedAt: 7 })] }) })
  expect(toBoard(state([session('s1', NOW, [run])]), NOW).projects[0]!.running[0]).toMatchObject({
    id: 'a', agentType: 'qa', title: 'Test things', over: false, progress: 50, step: { number: 2, of: 2 }, planChanged: true, activity: 'b', facts: null,
    openCall: { name: 'Bash', startedAt: 7 }, toolCalls: 1, rounds: 3, startedAt: 5, endedAt: null, parentRunId: 'p',
  })
  expect(toBoard(state([session('s1', NOW, [done('d', NOW)])]), NOW).projects[0]!.finished[0]).toMatchObject({ over: true, endedAt: NOW })
})
test('stays small and never carries results, whatever the logs hold', () => {
  const calls = Array.from({ length: 200 }, (_, i) => call(`${i}`, 'Bash', { target: 'npm' }))
  const runs = Array.from({ length: 313 }, (_, i) => runState(`run-${i}`, { round: round({ toolCalls: calls, result: 'SECRET report' }) }))
  runs[0]!.meta.agentType = 'x'.repeat(100_000); runs[0]!.meta.description = 'y'.repeat(100_000)
  const text = JSON.stringify(toBoard(state([session('s1', NOW, runs)]), NOW))
  expect(text).not.toContain('SECRET'); expect(text.length).toBeLessThan(200_000)
})
test('a run over its limit names the limit', () => {
  const use = (id: string, agentType: string, output: number) => runState(id, { tokens: { input: 0, output, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }, meta: { agentType } as never })
  const s = state([session('s1', NOW, [use('1', 'a', 6), use('2', 'a', 5), use('3', 'b', 11), use('4', 'b', 9)])])
  const over = (o = {}) => toBoard(s, NOW, { settings: { ...DEFAULT_SETTINGS, ...o } }).projects[0]!.running.map((c) => c.overLimit)
  expect(over({ tokenLimit: 10, agentTokenLimits: { a: 5 } })).toEqual([5, null, 10, null]); expect(over()).toEqual([null, null, null, null])
})
test('a card has what its agent normally uses, as soon as that is known', () => {
  const use = (output: number) => ({ input: 0, output, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }), known = runState('1', { usual: { tokens: { median: 200 } } as never, roundTokens: use(1) })
  expect(toBoard(state([session('s1', NOW, [known, runState('2')])]), NOW).projects[0]!.running.map((c) => c.usual)).toEqual([200, null])
})
test('ratings show on their own cards, and feedback comes along', () => {
  const feedback = [{ id: 'i', label: 'This run' as const, agentType: 'qa', what: 'x', todo: 'y', evidence: [] }]
  const board = toBoard(state([session('s1', NOW, [runState('a'), runState('b')])]), NOW, { ratings: new Map([['b', { agentType: 'qa', rating: 'up' }]]), feedback })
  expect(board.projects[0]!.running.map((c) => c.rating)).toEqual([null, 'up']); expect(board.feedback).toEqual(feedback)
})
test('of the finished agents, hidden ones take no place from the others and are not counted as more', () => {
  const builtIn = (id: string, at: number) => { const run = done(id, at); run.meta.isBuiltIn = true; return run }
  const s = state([session('s1', NOW, [...Array.from({ length: 13 }, (_, i) => builtIn(`b${i}`, NOW - i)), ...Array.from({ length: 14 }, (_, i) => done(`own${i}`, NOW - 100 - i))])])
  const { finished, finishedCount } = toBoard(s, NOW, { settings: { ...DEFAULT_SETTINGS, hideBuiltIn: true } }).projects[0]!, own = finished.filter((c) => !c.isBuiltIn)
  // The screens leave the hidden ones out, and take them off the count.
  expect(own.map((c) => c.id)).toEqual(Array.from({ length: 12 }, (_, i) => `own${i}`)); expect(finishedCount - (finished.length - own.length)).toBe(14); expect(finished.map((c) => c.endedAt)).toEqual(finished.map((c) => c.endedAt).sort((a, b) => b! - a!))
  const all = toBoard(s, NOW).projects[0]!; expect(all.finished.every((c) => c.isBuiltIn)).toBe(true); expect(all.finishedCount).toBe(27)
})
test('one that has just finished stays in its place with 100% complete, and is no longer counted as running', () => {
  const s = state([session('s1', NOW, [runState('old', { round: round({ startedAt: 10 }) }), done('d1', NOW - 5), done('d2', NOW - 5), runState('new', { round: round({ startedAt: NOW }) })])])
  const board = toBoard(s, NOW, { finishing: new Set(['d1']) }), [p] = board.projects
  expect(p!.running.map((c) => [c.id, c.over, c.progress])).toEqual([['old', false, null], ['d1', true, 100], ['new', false, null]]); expect(p!.running[1]).toMatchObject({ status: 'finished', activity: '100% complete', action: null, facts: null, endedAt: NOW - 5 })
  expect(p!.finished.map((c) => c.id)).toEqual(['d2']); expect(p!.finishedCount).toBe(1); expect(board.runningCount).toBe(2)
  const later = toBoard(s, NOW).projects[0]!; expect(later.running.map((c) => c.id)).toEqual(['old', 'new']); expect(later.finished.map((c) => c.activity)).toEqual(['Test things', 'Test things'])
})

describe('only what is going on now', () => {
  const shop = (...sessions: ReturnType<typeof session>[]) => ({ path: '/work/shop', name: 'shop', sessions }), site = (...sessions: ReturnType<typeof session>[]) => ({ path: '/work/site', name: 'site', sessions })
  const show = (projects: ReturnType<typeof shop>[], extras: Parameters<typeof toBoard>[2] = {}) => toBoard({ ...state([]), projects }, NOW, extras).projects.map((p) => [p.name, p.running.map((c) => c.id), p.finished.map((c) => c.id), p.finishedCount])
  const helper = (id: string, over = false) => { const run = over ? done(id, NOW - 1) : runState(id); return { ...run, meta: { ...run.meta, isBuiltIn: true } } }, hide = { settings: { ...DEFAULT_SETTINGS, hideBuiltIn: true } }
  test('while agents work, only their sessions show finished ones', () => {
    expect(show([shop(session('s1', NOW, [runState('a'), done('b', NOW - 50)]), session('s2', NOW, [done('c', NOW - 5)])), site(session('s3', NOW, [done('d', NOW - 1)]))])).toEqual([['shop', ['a'], ['b'], 1]])
  })
  test('two sessions at work both show theirs', () => {
    expect(show([shop(session('s1', NOW, [runState('a'), done('b', NOW - 50)])), site(session('s3', NOW, [runState('d'), done('e', NOW - 9)]))])).toEqual([['shop', ['a'], ['b'], 1], ['site', ['d'], ['e'], 1]])
  })
  test('when none works, the session stays in which one ended last', () => {
    const projects = (last: number) => [shop(session('s1', NOW, [done('b', NOW - 50), done('c', NOW - last)])), site(session('s3', NOW, [done('d', NOW - 20)]))]
    expect(show(projects(10))).toEqual([['shop', [], ['c', 'b'], 2]]); expect(show(projects(30))).toEqual([['site', [], ['d'], 1]])
  })
  test('one that has finished a moment ago still counts as at work', () => {
    expect(show([shop(session('s1', NOW, [done('a', NOW - 50), done('b', NOW - 60)])), site(session('s3', NOW, [done('d', NOW - 1)]))], { finishing: new Set(['a']) })).toEqual([['shop', ['a'], ['b'], 1]])
  })
  test('a hidden agent takes no place from the others', () => {
    const projects = [shop(session('s1', NOW, [done('a', NOW - 50)])), site(session('s3', NOW, [helper('h'), helper('i', true)]))]
    expect(show(projects, hide)).toEqual([['shop', [], ['a'], 1], ['site', ['h'], [], 0]]); expect(show(projects)).toEqual([['site', ['h'], ['i'], 1]])
  })
  test('one session with agents in two folders is still one', () => {
    expect(show([shop(session('s1', NOW, [runState('a')])), site(session('s1', NOW, [done('b', NOW - 9)]))])).toEqual([['shop', ['a'], [], 0], ['site', [], ['b'], 1]])
  })
})
