import { expect, test } from 'vitest'
import { usualUse, type RoundSummary } from '../src/usual.js'

const past = (toolCalls: number, o: Partial<RoundSummary> = {}): RoundSummary =>
  ({ agentType: 'qa', endedAt: 1, status: 'finished', toolCalls, durationMs: toolCalls * 10, tokens: toolCalls * 100, ...o })

test('says nothing with fewer than 5 finished rounds', () => {
  expect(usualUse([10, 20, 30, 40].map((n) => past(n)), 'qa')).toBeNull()
})
test('gives the median and 90th percentile', () => {
  expect(usualUse([50, 10, 40, 20, 30].map((n) => past(n)), 'qa')).toEqual({
    rounds: 5, toolCalls: { median: 30, p90: 50 }, durationMs: { median: 300, p90: 500 }, tokens: { median: 3000, p90: 5000 } })
})
test('ignores other agents and rounds that did not finish', () => {
  const list = [10, 20, 30, 40].map((n) => past(n))
  expect(usualUse([...list, past(50, { status: 'stopped' }), past(50, { agentType: 'dev' })], 'qa')).toBeNull()
})
