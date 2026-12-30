import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Lifetime } from '../src/lifetime.js'

let did: string[], lifetime: Lifetime
const engine = { start: () => { did.push('start') }, stop: () => { did.push('stop') } }
beforeEach(() => { vi.useFakeTimers(); did = []; lifetime = new Lifetime(engine) })
afterEach(() => { vi.useRealTimers() })

test.each(['tab', 'list'] as const)('showing the %s starts the engine at once, and only once', (who) => {
  expect(did).toEqual([]); lifetime.show(who, true); expect(did).toEqual(['start'])
  lifetime.show(who, true); lifetime.show('tab', true); lifetime.show('list', true); expect(did).toEqual(['start'])
})
test('it stops a minute after both are hidden', () => {
  lifetime.show('tab', true); lifetime.show('list', true)
  lifetime.show('tab', false); vi.advanceTimersByTime(120_000); expect(did).toEqual(['start'])
  lifetime.show('list', false); vi.advanceTimersByTime(59_999); expect(did).toEqual(['start']); vi.advanceTimersByTime(1); expect(did).toEqual(['start', 'stop'])
  lifetime.show('list', true); expect(did).toEqual(['start', 'stop', 'start'])
})
test('hiding twice does not give it another minute', () => {
  lifetime.show('tab', true); lifetime.show('tab', false); vi.advanceTimersByTime(40_000); lifetime.show('tab', false); lifetime.show('list', false)
  vi.advanceTimersByTime(20_000); expect(did).toEqual(['start', 'stop'])
})
test('showing one again within the minute changes nothing', () => {
  lifetime.show('tab', true); lifetime.show('tab', false); vi.advanceTimersByTime(59_999); lifetime.show('list', true)
  vi.advanceTimersByTime(120_000); expect(did).toEqual(['start'])
})
test('hiding what was never shown does nothing', () => { lifetime.show('tab', false); vi.advanceTimersByTime(120_000); expect(did).toEqual([]) })
test('dispose stops at once, and for good', () => {
  lifetime.show('tab', true); lifetime.show('tab', false); lifetime.dispose(); expect(did).toEqual(['start', 'stop'])
  vi.advanceTimersByTime(120_000); lifetime.show('tab', true); lifetime.dispose(); expect(did).toEqual(['start', 'stop'])
})
test('the wait can be shortened', () => {
  lifetime = new Lifetime(engine, 100); lifetime.show('tab', true); lifetime.show('tab', false); vi.advanceTimersByTime(100); expect(did).toEqual(['start', 'stop'])
})

/** A window on another computer. Each question waits for its answer, as it does in VS Code while nobody is connected. */
let questions: { answer(): Promise<void>; refuse(): Promise<void> }[]
const settled = () => vi.advanceTimersByTimeAsync(0)
const remote = () => {
  questions = []
  lifetime = new Lifetime(engine, 60_000, () => new Promise<void>((resolve, reject) => { questions.push({ answer: () => { resolve(); return settled() }, refuse: () => { reject(new Error('no')); return settled() } }) }))
}
/** The time until a window that doesn't answer counts as gone, when it goes right after the start. */
const GONE = 80_000

test('a window that answers is asked every 20 seconds, one question at a time, and nothing stops', async () => {
  remote(); lifetime.show('list', true); vi.advanceTimersByTime(19_999); expect(questions).toHaveLength(0)
  for (let i = 0; i < 30; i++) { vi.advanceTimersByTime(20_000); expect(questions).toHaveLength(i + 1); await questions[i]!.answer() } expect(did).toEqual(['start'])
})
test.each(['tab', 'list'] as const)('with the %s showing, the engine stops when nobody answers, and starts again with the late answer', async (who) => {
  remote(); lifetime.show(who, true); vi.advanceTimersByTime(GONE - 1); expect(did).toEqual(['start']); vi.advanceTimersByTime(1); expect(did).toEqual(['start', 'stop'])
  vi.advanceTimersByTime(3 * 3_600_000); expect(did).toEqual(['start', 'stop']); expect(questions).toHaveLength(1); await questions[0]!.answer(); expect(did).toEqual(['start', 'stop', 'start'])
})
test('it can go and come back several times', async () => {
  remote(); lifetime.show('tab', true); for (let i = 0; i < 3; i++) { vi.advanceTimersByTime(GONE); await questions[i]!.answer() } expect(did).toEqual(['start', 'stop', 'start', 'stop', 'start', 'stop', 'start'])
})
test('slow answers are answers', async () => {
  remote(); lifetime.show('tab', true); for (let i = 0; i < 5; i++) { vi.advanceTimersByTime(55_000); await questions.at(-1)!.answer() } expect(did).toEqual(['start'])
})
test('back with nothing showing starts nothing, and showing it later does', async () => {
  remote(); lifetime.show('tab', true); vi.advanceTimersByTime(GONE); lifetime.show('tab', false); await questions[0]!.answer(); vi.advanceTimersByTime(120_000); expect(did).toEqual(['start', 'stop']); expect(vi.getTimerCount()).toBe(0)
  lifetime.show('tab', true); expect(did).toEqual(['start', 'stop', 'start'])
})
test('hidden and gone in the same minute stops once, and a late answer changes nothing', async () => {
  remote(); lifetime.show('tab', true); vi.advanceTimersByTime(30_000); lifetime.show('tab', false); vi.advanceTimersByTime(300_000); expect(did).toEqual(['start', 'stop']); await questions[0]!.answer(); expect(did).toEqual(['start', 'stop']); expect(vi.getTimerCount()).toBe(0)
})
test('what is shown while the window counts as gone starts the engine, and the late answer not a second one', async () => {
  remote(); lifetime.show('tab', true); vi.advanceTimersByTime(GONE); lifetime.show('list', true); expect(did).toEqual(['start', 'stop', 'start']); await questions[0]!.answer(); expect(did).toEqual(['start', 'stop', 'start'])
  // It is watched like the first one.
  vi.advanceTimersByTime(GONE); expect(did).toEqual(['start', 'stop', 'start', 'stop'])
})
test('an unanswered question from before a stop does not hide that the window is gone after the next start', () => {
  remote(); lifetime.show('tab', true); vi.advanceTimersByTime(20_000); lifetime.show('tab', false); vi.advanceTimersByTime(60_000); expect(did).toEqual(['start', 'stop']); lifetime.show('tab', true); vi.advanceTimersByTime(GONE); expect(did).toEqual(['start', 'stop', 'start', 'stop'])
})
test('after a night asleep there is one late look, which stops nothing', async () => {
  remote(); lifetime.show('tab', true); vi.advanceTimersByTime(20_000); vi.setSystemTime(Date.now() + 8 * 3_600_000); vi.advanceTimersByTime(20_000); expect(did).toEqual(['start']); await questions[0]!.answer(); vi.advanceTimersByTime(20_000); expect(questions).toHaveLength(2); expect(did).toEqual(['start'])
})
test('a refused question says nothing: it is asked again, and only an answer brings the window back', async () => {
  remote(); lifetime.show('tab', true); for (let i = 0; i < 10; i++) { vi.advanceTimersByTime(20_000); await questions[i]!.refuse() } expect(did).toEqual(['start'])
  vi.advanceTimersByTime(GONE); expect(did).toEqual(['start', 'stop']); await questions[10]!.refuse(); expect(did).toEqual(['start', 'stop']); vi.advanceTimersByTime(20_000); await questions[11]!.answer(); expect(did).toEqual(['start', 'stop', 'start'])
})
test.each([30_000, GONE])('disposed after %i ms without an answer, it stays stopped, and nothing is left running', async (ms) => {
  remote(); lifetime.show('tab', true); vi.advanceTimersByTime(ms); lifetime.dispose(); expect(did).toEqual(['start', 'stop']); expect(vi.getTimerCount()).toBe(0); await questions[0]!.answer(); expect(did).toEqual(['start', 'stop']); expect(vi.getTimerCount()).toBe(0)
})
test('the looks keep no process alive', () => {
  vi.useRealTimers(); const timers = vi.spyOn(globalThis, 'setInterval'); remote(); lifetime.show('tab', true); expect(timers.mock.results).toHaveLength(1); expect((timers.mock.results[0]!.value as NodeJS.Timeout).hasRef()).toBe(false); lifetime.dispose(); timers.mockRestore()
})
test('a window on this computer has no timer at all', () => { lifetime.show('tab', true); expect(vi.getTimerCount()).toBe(0) })
test('the README says the same times as this', async () => {
  expect(readFileSync(join(import.meta.dirname, '../README.md'), 'utf8')).toContain('stops reading a minute after both are out of sight. In a remote window that lost its connection, it stops after 60 to 80 seconds.')
  // Lost right after an answer, and just before the next question.
  for (const [since, seconds] of [[0, 80], [19_999, 60]] as const) {
    did = []; remote(); lifetime.show('tab', true); await vi.advanceTimersByTimeAsync(20_000); await questions[0]!.answer(); await vi.advanceTimersByTimeAsync(since); const from = Date.now()
    while (!did.includes('stop')) await vi.advanceTimersByTimeAsync(100); expect(Math.round((Date.now() - from) / 1_000)).toBe(seconds)
  }
})
