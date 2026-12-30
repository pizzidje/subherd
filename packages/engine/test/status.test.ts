import { expect, test } from 'vitest'
import { getProgress, getStatus, openCall, type RunMeta } from '../src/status.js'
import type { Round } from '../src/types.js'

const MIN = 60_000
const NOW = 1_000 * MIN
const START = NOW - 300 * MIN

const round = (o: Partial<Round> = {}): Round => ({ index: 0, startedAt: START, lastActivityAt: NOW, toolCalls: [], responses: [], endedOnApiError: false, ...o })
const meta = (o: Partial<RunMeta> = {}): RunMeta => ({ agentType: 'a', isBuiltIn: false, description: '', finished: false, stoppedByUser: false, updatedAt: NOW, ...o })
const call = (minutesAgo: number, ended = false) => ({ id: 't', name: 'Bash', inputHash: '', startedAt: NOW - minutesAgo * MIN, ...(ended ? { endedAt: NOW } : {}) })
const idle = (minutes: number) => ({ lastActivityAt: NOW - minutes * MIN })

test.each<[string, Partial<Round>, Partial<RunMeta>, string]>([
  ['stopped by the user', {}, { stoppedByUser: true }, 'stopped'],
  ['marked finished after an API error', { endedOnApiError: true }, { finished: true }, 'failed'],
  ['round closed', { closedAt: NOW }, {}, 'finished'],
  ['marked finished', {}, { finished: true }, 'finished'],
  ['silent for 61 minutes', idle(61), {}, 'ended'],
  ['open call, silent for 61 minutes', { ...idle(61), toolCalls: [call(61)] }, {}, 'long-step'],
  ['open call, silent for 181 minutes', { ...idle(181), toolCalls: [call(181)] }, {}, 'ended'],
  ['open call for 5 minutes', { ...idle(5), toolCalls: [call(5)] }, {}, 'long-step'],
  ['open call for 4 minutes', { ...idle(4), toolCalls: [call(4)] }, {}, 'working'],
  ['silent for 2 minutes', idle(2), {}, 'quiet'],
  ['silent for 1 minute', idle(1), {}, 'working'],
  ['marked finished before the latest activity', {}, { finished: true, updatedAt: NOW - 5_000 }, 'working'],
  ['marked stopped before the latest activity', {}, { stoppedByUser: true, updatedAt: NOW - 5_000 }, 'working'],
  ['marked failed, then continued', { endedOnApiError: true }, { finished: true, updatedAt: NOW - 5_000 }, 'working'],
  ['finished long ago, now resumed', { index: 1, startedAt: NOW - 10_000 }, { finished: true, stoppedByUser: true, updatedAt: START }, 'working'],
])('%s', (_name, r, m, expected) => {
  expect(getStatus(round(r), meta(m), NOW)).toBe(expected)
})

test('the open call is the oldest one without a result', () => {
  expect(openCall(round({ toolCalls: [call(9, true), call(6), call(2)] }))?.startedAt).toBe(NOW - 6 * MIN)
  expect(openCall(round())).toBeUndefined()
})
test('of calls that started at the same moment, the first one is the open call', () => {
  const [a, b, c] = [call(6), call(6), call(6)]; expect(openCall(round({ toolCalls: [call(2), a, b, c] }))).toBe(a)
  a.endedAt = 1; expect(openCall(round({ toolCalls: [a, b, c] }))).toBe(b)
})

const at2of4 = { checklist: { steps: ['a', 'b', 'c', 'd'], current: 2, revised: false } }
test('progress is 100 only when finished, otherwise from the checklist, otherwise unknown', () => {
  expect(getProgress(round(at2of4), 'working')).toBe(25)
  expect(getProgress(round(at2of4), 'stopped')).toBe(25)
  expect(getProgress(round(at2of4), 'finished')).toBe(100)
  expect(getProgress(round(), 'finished')).toBe(100)
  expect(getProgress(round(), 'working')).toBeNull()
})
