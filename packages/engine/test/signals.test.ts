import { expect, test } from 'vitest'
import { callSignals, signalsOf, type Found, type Signal } from '../src/feedback.js'
import { openCall } from '../src/status.js'
import { FAILED_TIMES, REPEATED_TIMES, REREAD_TIMES } from '../src/thresholds.js'
import { RunTracker } from '../src/tracker.js'
import type { LogRow, Round, ToolCall } from '../src/types.js'
import type { Usual } from '../src/usual.js'
import { prompt, response } from './helpers.js'
import { call, round } from './states.js'

const MIN = 60_000, NOW = 100 * MIN
const calls = (n: number, name: string, o: Partial<ToolCall> = {}, from = 0) => Array.from({ length: n }, (_, i) => call(`${name}${from + i}`, name, { inputHash: 'same', endedAt: 1, ...o }))
const use = (output: number) => [{ messageId: 'm', at: 0, model: 'm', speed: 'standard', usage: { input: 0, output, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 } }]
const usual = (median: number): Usual => ({ rounds: 5, toolCalls: { median: 1, p90: 1 }, durationMs: { median: 1, p90: 1 }, tokens: { median, p90: median } })
const found = (r: Parameters<typeof round>[0], o: Partial<Parameters<typeof signalsOf>[1]> = {}) => signalsOf(round({ lastActivityAt: NOW, ...r }), { status: 'working', now: NOW, usual: null, limit: null, runTokens: 0, ...o }).map((s) => [s.signal, s.callIds])

test('the same command failing: 3 times, not 2', () => {
  expect(found({ toolCalls: calls(2, 'Bash', { isError: true }) })).toEqual([])
  expect(found({ toolCalls: calls(3, 'Bash', { isError: true }) })).toEqual([['command-failing', ['Bash0', 'Bash1', 'Bash2']]])
  expect(found({ toolCalls: calls(3, 'Bash', { isError: true }).map((c, i) => ({ ...c, inputHash: `${i}` })) })).toEqual([])
})
test('the same call repeated: 4 times, not 3', () => {
  expect(found({ toolCalls: calls(3, 'Grep') })).toEqual([]); expect(found({ toolCalls: calls(4, 'Grep') })).toEqual([['repeating', ['Grep0', 'Grep1', 'Grep2', 'Grep3']]])
  expect(found({ toolCalls: [...calls(2, 'Grep'), ...calls(2, 'Glob')] })).toEqual([])
})
test('a call that fails and repeats is only called failing', () => {
  expect(found({ toolCalls: [...calls(3, 'Bash', { isError: true }), ...calls(3, 'Bash', {}, 3)] })).toEqual([['command-failing', ['Bash0', 'Bash1', 'Bash2']]])
})
test('the same file read: 5 times, not 4, and not also called repeating', () => {
  const reads = (n: number, same: boolean) => calls(n, 'Read', { target: '/a/b.ts' }).map((c, i) => ({ ...c, inputHash: same ? 'x' : `${i}` }))
  expect(found({ toolCalls: reads(4, false) })).toEqual([]); expect(found({ toolCalls: reads(5, false) })).toEqual([['rereading', ['Read0', 'Read1', 'Read2', 'Read3', 'Read4']]])
  expect(found({ toolCalls: reads(5, true) }).map(([s]) => s)).toEqual(['rereading'])
})
test('stuck: 10 minutes quiet or on one step, not before, and never when over', () => {
  const quiet = (min: number, status = 'quiet' as const) => found({ lastActivityAt: NOW - min * MIN }, { status })
  expect(quiet(9.9)).toEqual([]); expect(quiet(10)).toEqual([['stuck', []]]); expect(found({ lastActivityAt: 0 }, { status: 'ended' })).toEqual([])
  const step = (min: number) => found({ lastActivityAt: NOW - min * MIN, toolCalls: [call('t', 'Bash', { startedAt: NOW - min * MIN })] }, { status: 'long-step' })
  expect(step(9.9)).toEqual([]); expect(step(10)).toEqual([['stuck', ['t']]])
})
test('heavy use: past the limit, or 3 times the usual', () => {
  expect(found({}, { limit: 100, runTokens: 100 })).toEqual([]); expect(found({}, { limit: 100, runTokens: 101 })).toEqual([['heavy-use', []]])
  expect(found({ responses: use(299) }, { usual: usual(100) })).toEqual([]); expect(found({ responses: use(300) }, { usual: usual(100) })).toEqual([['heavy-use', []]])
  expect(found({}, { usual: usual(0) })).toEqual([])
})
test('two failing commands are two findings', () => {
  expect(found({ toolCalls: [...calls(3, 'Bash', { isError: true }), ...calls(3, 'Bash', { isError: true, inputHash: 'other' }, 3)] }).map(([s]) => s)).toEqual(['command-failing', 'command-failing'])
})
test('a result that arrives later is noticed', () => {
  const r = round({ lastActivityAt: NOW, toolCalls: calls(3, 'Bash', { isError: undefined, endedAt: undefined }) }), names = () => signalsOf(r, { status: 'working', now: NOW, usual: null, limit: null, runTokens: 0 }).map((s) => s.signal)
  expect(names()).toEqual([]); for (const c of r.toolCalls) { c.isError = true; c.endedAt = 1 } expect(names()).toEqual(['command-failing'])
  r.toolCalls.push(...calls(5, 'Read', { target: '/a.ts' })); expect(names()).toEqual(['command-failing', 'rereading'])
})
test('asking again gives the same answer, not a longer one', () => {
  const r = round({ lastActivityAt: NOW - 12 * MIN }), ask = () => signalsOf(r, { status: 'quiet', now: NOW, usual: null, limit: 1, runTokens: 5 }).length
  expect([ask(), ask(), ask()]).toEqual([2, 2, 2])
})

test('each call is looked at once, however long a round gets', () => {
  let looks = 0; const r = round()
  for (let i = 0; i < 300; i++) {
    r.toolCalls.push(Object.defineProperty(call(`c${i}`, 'Bash'), 'inputHash', { get: () => { looks++; return `${i % 7}` } })); callSignals(r)
  }
  expect(looks).toBe(300); expect(callSignals(r)).toHaveLength(7)
})

/** The same findings the plain way: everything from the beginning, remembering nothing. */
function plainly({ toolCalls }: Round): Found[] {
  const found = (signal: Signal, all: ToolCall[], times: number): Found => ({ signal, callIds: all.map((c) => c.id), key: all[0]!.id, level: Math.floor(all.length / times) })
  const firsts = (same: (a: ToolCall, b: ToolCall) => boolean, all = toolCalls) => all.filter((c, i) => all.findIndex((o) => same(o, c)) === i).map((c) => all.filter((o) => same(o, c)))
  const rereading = firsts((a, b) => a.target === b.target, toolCalls.filter((c) => c.name === 'Read' && c.target !== undefined)).filter((g) => g.length >= REREAD_TIMES)
  const same = firsts((a, b) => a.name === b.name && a.inputHash === b.inputHash).flatMap((g) => {
    const failed = g.filter((c) => c.isError)
    if (failed.length >= FAILED_TIMES) return [found('command-failing', failed, FAILED_TIMES)]
    return g.length >= REPEATED_TIMES && !rereading.some((r) => r.includes(g[0]!)) ? [found('repeating', g, REPEATED_TIMES)] : []
  })
  return [...same, ...rereading.map((g) => found('rereading', g, REREAD_TIMES))]
}
const plainOpenCall = ({ toolCalls }: Round) => toolCalls.filter((c) => c.endedAt === undefined).sort((a, b) => a.startedAt - b.startedAt)[0]
/** Numbers from 0 to `n` that look random and are the same each time. */
const chance = (seed: number) => (n: number) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n }

/** Makes up a run and compares after every row. Gives what came up. */
function compare(seed: number): string[] {
  const pick = chance(seed), log = new RunTracker(), waiting: string[] = [], seen = new Set<string>()
  let at = 0, id = 0
  const input = (name: string) => name === 'Read' ? { file_path: `/${pick(3)}.ts`, ...(pick(2) ? { offset: pick(3) } : {}) } : name === 'Bash' ? { command: `make ${pick(4)}` } : pick(5) ? { pattern: `${pick(3)}` } : {}
  const rows: (() => LogRow)[] = [
    // Several calls at once start at the same moment, and the same message can be written as several rows.
    () => response(at, `m${pick(3) ? ++id : id}`, { toolUses: Array.from({ length: 1 + pick(3) }, () => { const name = ['Read', 'Bash', 'Grep'][pick(3)]!; waiting.push(`c${++id}`); return { id: `c${id}`, name, input: input(name) } }) }),
    // Results come in any order, late, more than once, for an earlier round or for a call nobody knows.
    () => ({ kind: 'tool-results', at, results: Array.from({ length: 1 + pick(3) }, () => ({ id: pick(9) ? waiting.splice(pick(waiting.length || 1), pick(8) ? 1 : 0)[0] ?? 'c1' : 'unknown', isError: pick(3) > 0 })) }),
  ]
  log.push(prompt(at))
  for (let n = 0; n < 150; n++) {
    at += pick(3); log.push(pick(25) ? rows[pick(5) < 3 ? 0 : 1]!() : response(at, `h${n}`, { toolUses: [{ id: `h${n}`, name: 'SubagentHandback', input: {} }] })); if (!pick(25)) log.push(prompt(at))
    // With every second seed, not every change is looked at when it happens.
    if (seed % 2 === 0 || pick(4)) for (const r of log.rounds) { const now = callSignals(r); expect(now, `seed ${seed}, row ${n}`).toEqual(plainly(r)); expect(openCall(r), `seed ${seed}, row ${n}`).toBe(plainOpenCall(r)); for (const f of now) seen.add(f.signal) }
  }
  for (const r of log.rounds) expect(callSignals(r), `seed ${seed}, at the end`).toEqual(plainly(r))
  return [...seen, ...(log.rounds.length > 1 ? ['several rounds'] : [])]
}
test('a growing run gives what counting from the beginning gives, after every row', () => {
  const seen = Array.from({ length: 80 }, (_, seed) => compare(seed)).flat()
  for (const what of ['command-failing', 'repeating', 'rereading', 'several rounds']) expect(seen.filter((s) => s === what).length, what).toBeGreaterThan(20)
  // 80 runs of 150 rows, compared in full again and again: 0.6 seconds on a Mac. On GitHub's Windows computers this file once took 1.9 seconds, and another time this test alone took 5.9.
}, 30_000)
