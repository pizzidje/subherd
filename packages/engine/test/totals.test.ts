import { expect, test } from 'vitest'
import { RunningTotal } from '../src/totals.js'
import type { ResponseUse, TokenCounts } from '../src/types.js'
import { noTokens } from './helpers.js'

const use = (usage: Partial<TokenCounts>, o: Partial<ResponseUse> = {}): ResponseUse => ({ messageId: 'm', at: 1, model: 'claude-opus-5-9', speed: 'standard', usage: { ...noTokens, ...usage }, ...o })

test('tokens of every kind are added up, of any model and speed', () => {
  const sum = new RunningTotal()
  sum.add(use({ input: 1, output: 2, cacheRead: 3 })); sum.add(use({ input: 10, cacheWrite5m: 4, cacheWrite1h: 5 }, { model: '<synthetic>', speed: 'fast' }))
  expect(sum.tokens).toEqual({ input: 11, output: 2, cacheRead: 3, cacheWrite5m: 4, cacheWrite1h: 5 }); expect(sum.unknownUsage).toBe(false)
})
test('one response in an unknown shape marks the whole sum', () => {
  const sum = new RunningTotal()
  sum.add(use({}, { unknownUsage: true })); sum.add(use({ input: 1 }))
  expect(sum.unknownUsage).toBe(true)
})
