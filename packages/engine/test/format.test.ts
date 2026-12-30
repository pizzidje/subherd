import { expect, test } from 'vitest'
import { formatDuration, formatTokens } from '../src/format.js'
import { noTokens } from './helpers.js'

test.each([[0, '0'], [950, '950'], [999, '999'], [1_000, '1k'], [84_210, '84k'], [999_499, '999k'], [999_999, '1.0M'], [1_240_000, '1.2M'], [2_500_000_000, '2.5B']])('%i tokens', (n, text) => {
  expect(formatTokens({ ...noTokens, output: n })).toBe(text)
})
test('adds up every kind of token', () => {
  expect(formatTokens({ input: 1, output: 2, cacheRead: 3, cacheWrite5m: 4, cacheWrite1h: 5 })).toBe('15')
})
test.each([[-5, '0s'], [0, '0s'], [20_000, '20s'], [192_000, '3m 12s'], [180_000, '3m 0s'], [7_500_000, '2h 5m'], [90_000_000, '1d 1h']])('%i ms', (ms, text) => {
  expect(formatDuration(ms)).toBe(text)
})
