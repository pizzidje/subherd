import { join } from 'node:path'
import { build } from 'esbuild'
import { expect, test } from 'vitest'
import type { Card } from '@subherd/engine/browser'
import { cardText, clean, STATUS_WORD } from '../src/card-text.js'
import { card, finished, NOW } from './made-up.js'

const label = (over: Partial<Card> = {}) => cardText(card(over), NOW).label
const notes = (over: Partial<Card> = {}) => cardText(card(over), NOW).notes
const long: Partial<Card> = { status: 'long-step', openCall: { name: 'Bash', startedAt: NOW - 12 * 60_000 } }

test('says everything in its label', () => expect(label()).toBe('my-bug-finder, working, 50 percent, Running tests, 210k tokens, 9m 40s'))
test('gives each part by itself', () => {
  expect(cardText(card(), NOW)).toEqual({ name: 'my-bug-finder', activity: 'Running tests', notes: [], progress: '50%', step: '', tokens: '210k', time: '9m 40s', label: label() })
})
test('says which step it is on instead of 0%, and beside every other percentage', () => {
  const at = (progress: number | null, step: Card['step']) => { const t = cardText(card({ progress, step }), NOW); return [t.progress, t.step] }
  expect(at(0, { number: 1, of: 2 })).toEqual(['Step 1 of 2', '']); expect(at(50, { number: 2, of: 2 })).toEqual(['50%', 'Step 2 of 2'])
  expect(at(0, null)).toEqual(['0%', '']); expect(at(100, null)).toEqual(['100%', '']); expect(at(null, null)).toEqual(['', ''])
  expect(label({ progress: 0, step: { number: 1, of: 2 } })).toContain('working, step 1 of 2, Running tests'); expect(label({ step: { number: 2, of: 2 } })).toContain('working, 50 percent, step 2 of 2, Running tests')
})
test('each status has its own word', () => expect(Object.values(STATUS_WORD)).toEqual(['Working', 'Long step', 'Quiet', 'Ended', 'Failed', 'Stopped', 'Finished']))
test('a long step names the tool, the time and what it may mean', () => {
  expect(cardText(card(long), NOW)).toMatchObject({ activity: 'Bash, 12 min', notes: [{ text: 'may be waiting for you or stuck' }] })
  expect(label(long)).toBe('my-bug-finder, long step, 50 percent, Bash, 12 min, may be waiting for you or stuck, 210k tokens, 9m 40s')
  expect(cardText(card({ ...long, openCall: { name: 'Bash', startedAt: NOW - 125 * 60_000 } }), NOW).activity).toBe('Bash, 2 h 5 min')
})
test('a narrow place gets shorter words for a long step, and nothing else changes', () => {
  expect(cardText(card(long), NOW, true).notes).toEqual([{ text: 'maybe waiting or stuck' }]); expect(notes(long)).toEqual([{ text: 'may be waiting for you or stuck' }])
  expect(cardText(card({ rounds: 3 }), NOW, true)).toEqual(cardText(card({ rounds: 3 }), NOW))
})
test('gives facts when there is no percentage', () => {
  const facts = '45 tool calls, usually about 44'; expect(notes({ progress: null, facts })).toEqual([{ text: facts }])
  expect(label({ progress: null, facts })).toContain('no percentage, Running tests, 45 tool calls, usually about 44')
})
test('says what the agent does within its step', () => expect(label({ action: 'Editing cart.test.ts' })).toContain('Running tests, Editing cart.test.ts'))
test('notes come in one order, and only the limit is a warning', () => {
  expect(notes({ ...long, overLimit: 200_000, rounds: 3, planChanged: true, action: 'Left out during a long step' })).toEqual([{ text: 'may be waiting for you or stuck' }, { text: 'Over your 200k limit', warning: true }, { text: 'Round 3' }, { text: 'Plan changed' }])
  expect(label({ overLimit: 200_000 })).toContain('Over your 200k limit')
})
test('time stops when the agent is over', () => expect(cardText(finished({ startedAt: NOW - 100_000, endedAt: NOW - 40_000 }), NOW).time).toBe('1m 0s'))
test('endless text is cut', () => {
  const { name, activity, notes } = cardText(card({ agentType: 'x'.repeat(10_000), activity: 'y'.repeat(10_000), action: 'z'.repeat(10_000) }), NOW)
  expect([name, activity, notes[0]!.text]).toEqual(['x', 'y', 'z'].map((letter) => `${letter.repeat(100)}…`))
})
test('a name is cut, but never in the middle of an emoji', () => expect(cardText(card({ agentType: `${'a'.repeat(99)}🦊b` }), NOW).name).toBe(`${'a'.repeat(99)}…`))
test.each([
  ['a colour', '\x1b[31mred\x1b[0m', 'red'], ['a title', 'a\x1b]0;evil\x07b\x1b]2;x\x1b\\c\x9d0;x\x9cd', 'abcd'], ['commands in one sign', 'a\x9b2Jb\x9b31mc', 'abc'], ['short commands', 'a\x1bcb\x1b(0c', 'abc'], ['a title that never ends', 'a\x1b]0;never', 'a0;never'],
  ['signs that turn the text', '\u202eevil\u2066 gnp\u200f\u061c', 'evil gnp'], ['line breaks', ' two\r\nlines\u2028x\t', 'two lines x'], ['what is ordinary', 'my [31m-agent 👩‍👩‍👧 مراجع', 'my [31m-agent 👩‍👩‍👧 مراجع'],
])('a name has nothing left of %s', (_, name, shown) => { expect(clean(name)).toBe(shown); expect(cardText(card({ agentType: name, activity: name, action: name }), NOW)).toMatchObject({ name: shown, activity: shown, notes: [{ text: shown }] }) })
test('cleaning a name takes no time, whatever is in it', () => {
  const from = performance.now(); for (const part of ['\x1b[', '\x9b', '\x1b]', '\x9d', '\x1b[1;', '\x1b(', '\x1b]0;x', '\x9b ']) clean(part.repeat(100_000)); expect(performance.now() - from).toBeLessThan(1_000)
})
test('an agent whose name has only such signs is unknown', () => expect(cardText(card({ agentType: '\u202e\n' }), NOW).name).toBe('unknown agent'))
test('works without a page: no screens, no React and no styles come with it', async () => {
  const { metafile } = await build({ entryPoints: [join(import.meta.dirname, '../src/card-text.ts')], bundle: true, write: false, metafile: true, logLevel: 'silent', alias: { '@subherd/engine/browser': join(import.meta.dirname, '../../engine/src/browser.ts') } })
  const files = Object.keys(metafile.inputs); expect(files.length).toBeGreaterThan(1); expect(files.filter((f) => /\.(tsx|css)$|node_modules/.test(f))).toEqual([])
})
