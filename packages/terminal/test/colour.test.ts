import { expect, test } from 'vitest'
import { COLOURS } from '../../ui/src/mascots/looks.js'
import { sgr } from '../src/colour.js'

test('every depth gets the nearest colour it has', () => {
  expect(sgr('#0A84FF', 'fg', 24)).toBe('38;2;10;132;255')
  expect(sgr('#0A84FF', 'fg', 8)).toBe('38;5;33')
  expect(sgr('#0A84FF', 'fg', 4)).toBe('94')
  expect(sgr('#0A84FF', 'fg', 1)).toBe('')
})
test('and the same behind a letter', () => {
  expect([24, 8, 4, 1].map((depth) => sgr('#0A84FF', 'bg', depth as never))).toEqual(['48;2;10;132;255', '48;5;33', '104', ''])
})
test.each([['#000000', 16, 30], ['#FFFFFF', 231, 97], ['#FF0000', 196, 91], ['#8E8E93', 245, 90], ['#30D158', 41, 92], ['#1B2030', 234, 30]])('%s is %i of 256 and %i of 16', (hex, of256, of16) => {
  expect([sgr(hex, 'fg', 8), sgr(hex, 'fg', 4)]).toEqual([`38;5;${of256}`, `${of16}`])
})
test('the first 16 of the 256 colours are never used, because every theme changes them', () => {
  for (const hex of Object.values(COLOURS).flat()) expect(Number(sgr(hex, 'fg', 8).split(';')[2])).toBeGreaterThanOrEqual(16)
})
test('all mascot colours stay apart with 256 colours', () => {
  const bodies = Object.values(COLOURS).map(([body]) => sgr(body, 'fg', 8)); expect(new Set(bodies).size).toBe(bodies.length)
})
test('a grey creature stays grey and a dark yellow one does not turn orange', () => {
  expect(COLOURS.steel.map((c) => sgr(c, 'fg', 8))).toEqual(['38;5;247', '38;5;252', '38;5;242'])
  expect(sgr(COLOURS.yellow[2], 'fg', 8)).toBe('38;5;136')
})
test.each(Object.entries(COLOURS))('with 256 colours the body and the shades of %s can be told apart', (_name, shades) => {
  expect(new Set(shades.map((c) => sgr(c, 'fg', 8))).size).toBe(3)
})
