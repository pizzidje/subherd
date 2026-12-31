// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Gauge } from '../src/Gauge.js'
import { isTicking } from '../src/mascots/clock.js'
import { theme } from './made-up.js'

afterEach(() => { cleanup(); vi.useRealTimers() })
type Props = Parameters<typeof Gauge>[0]
const show = (progress: number | null, status: Props['status'], still?: boolean, text = progress === null ? '' : `${progress}%`) => {
  const { container } = render(<Gauge progress={progress} status={status} still={still} text={text} />), lines = [...container.querySelectorAll<SVGLineElement>('line')].map((l) => l.dataset.lit === 'true')
  return { container, lines, lit: lines.filter(Boolean).length, ticks: lines.length, bar: container.querySelector<HTMLElement>('[role=progressbar]')! }
}
test('half way lights 13 of 25 ticks', () => {
  const { container, lit, ticks, bar } = show(50, 'working')
  expect([lit, ticks]).toEqual([13, 25]); expect(container.textContent).toBe('50%'); expect(bar.getAttribute('aria-valuenow')).toBe('50')
})
test('no percentage lights nothing and shows no number', () => {
  const { container, bar, lit } = show(null, 'working')
  expect(lit).toBe(0); expect(container.textContent).not.toMatch(/\d/); expect(bar.getAttribute('aria-valuetext')).toBe('No percentage'); expect(bar.hasAttribute('aria-valuenow')).toBe(false)
})
test.each([[0, 0], [1, 1], [99, 24], [100, 25]])('%i%% lights %i ticks', (progress, lit) => expect(show(progress, 'working').lit).toBe(lit))
test('words in place of 0% are smaller than a number, so that they fit', () => {
  const { container, bar, lit } = show(0, 'working', false, 'Step 1 of 2'), text = container.querySelector<HTMLElement>('.percent')!; expect([text.textContent, text.dataset.words, lit]).toEqual(['Step 1 of 2', 'true', 0])
  expect([bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuetext')]).toEqual(['0', 'Step 1 of 2']); cleanup(); expect(show(50, 'working').container.querySelector<HTMLElement>('.percent')!.dataset.words).toBe('false')
})
test('finished shows 100%', () => expect(show(100, 'finished').container.textContent).toBe('100%'))
test('stopped keeps the last percentage', () => expect(show(40, 'stopped').container.textContent).toBe('40%'))
test('the ticks are lit from the left without a gap', () => { for (let progress = 0; progress <= 100; progress++) { const { lines, lit } = show(progress, 'working'); expect(lines).toEqual(lines.map((_, i) => i < lit)); cleanup() } })
test.each([null, 42])('nothing in it moves by itself at %s: it has no clock, and stays the same for as long as its number does', (progress) => {
  vi.useFakeTimers(); const { container } = show(progress, 'working'), before = container.innerHTML; expect([isTicking(), vi.getTimerCount()]).toEqual([false, 0])
  act(() => { vi.advanceTimersByTime(60_000) }); expect(container.innerHTML).toBe(before)
})
test('a tick may only fade in, not with less motion and not in a gauge that stands still', () => {
  const rules = theme.split('\n').filter((l) => l.includes('.gauge') && /transition|animation/.test(l)); expect(rules).toEqual(["@media (prefers-reduced-motion: no-preference) { .gauge:not([data-still='true']) line { transition: stroke 0.4s; } }"])
  expect(theme).not.toMatch(/@keyframes|animation/); expect(show(42, 'working', true).bar.dataset.still).toBe('true'); expect(show(42, 'working').bar.dataset.still).not.toBe('true')
})
