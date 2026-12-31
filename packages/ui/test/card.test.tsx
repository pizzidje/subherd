// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Card as CardData } from '@subherd/engine/browser'
import { Card } from '../src/Card.js'
import { lookOf } from '../src/mascots/looks.js'
import { card, finished, NOW } from './made-up.js'

afterEach(cleanup)
const show = (data: CardData, small = false) => {
  const onOpen = vi.fn()
  const { container } = render(<Card card={data} look={lookOf(data.agentType)} small={small} now={NOW} onOpen={onOpen} />)
  return { onOpen, container, button: screen.getByRole('button'), text: container.textContent ?? '' }
}
test('says everything in its label', () => {
  expect(show(card()).button.getAttribute('aria-label')).toBe('my-bug-finder, working, 50 percent, Running tests, 210k tokens, 9m 40s')
})
test('opens its details', () => {
  const { button, onOpen } = show(card()); fireEvent.click(button); expect(onOpen).toHaveBeenCalledWith('a1')
})
test('each status has its own word and symbol', () => {
  const seen = (['working', 'long-step', 'quiet', 'ended', 'failed', 'stopped', 'finished'] as const).map((status) => {
    const { container } = show(card({ status, over: !['working', 'long-step', 'quiet'].includes(status) }))
    const found = [container.querySelector('.status')!.textContent, container.querySelector('.status path')!.getAttribute('d')]
    cleanup(); return found
  })
  expect(seen.map(([word]) => word)).toEqual(['Working', 'Long step', 'Quiet', 'Ended', 'Failed', 'Stopped', 'Finished'])
  expect(new Set(seen.map(([, symbol]) => symbol)).size).toBe(7)
})
test('a long step names the tool, the time and what it may mean', () => {
  const { text, button } = show(card({ status: 'long-step', openCall: { name: 'Bash', startedAt: NOW - 12 * 60_000 } }))
  expect(text).toContain('Bash, 12 min'); expect(text).toContain('may be waiting for you or stuck'); expect(button.getAttribute('aria-label')).toContain('Bash, 12 min, may be waiting for you or stuck')
})
test('shows facts when there is no percentage', () => {
  const { text, button } = show(card({ progress: null, facts: '45 tool calls, usually about 44' }))
  expect(text).toContain('45 tool calls, usually about 44'); expect(text).not.toContain('%'); expect(button.getAttribute('aria-label')).toContain('no percentage, Running tests, 45 tool calls, usually about 44')
})
test('shows what the agent does within its step', () => {
  const { text, button } = show(card({ action: 'Editing cart.test.ts' })); expect(text).toContain('Running tests'); expect(text).toContain('Editing cart.test.ts'); expect(button.getAttribute('aria-label')).toContain('Running tests, Editing cart.test.ts')
})
test('says which step it is on instead of 0%, and beside the percentage once there is one', () => {
  const { text } = show(card({ progress: 0, step: { number: 1, of: 2 } })); expect(text).toContain('Step 1 of 2'); expect(text).not.toContain('%'); cleanup()
  const later = show(card({ step: { number: 2, of: 2 }, action: 'Editing cart.test.ts' })); expect(later.text).toContain('50%'); expect(later.container.querySelector('.notes')!.textContent).toBe('Step 2 of 2Editing cart.test.ts'); cleanup()
  const step = { number: 2, of: 2 }, long = { status: 'long-step', openCall: { name: 'Bash', startedAt: NOW - 12 * 60_000 } } as const
  for (const [over, first] of [[long, 'may be waiting for you or stuck'], [{ overLimit: 200_000 }, 'Over your 200k limit']] as const) { const { container, button } = show(card({ step, ...over })); expect(container.querySelector('.notes')!.textContent).toBe(first); expect(button.getAttribute('aria-label')).toContain('step 2 of 2'); cleanup() }
})
test('says when the plan changed and which round it is', () => {
  const { text } = show(card({ planChanged: true, rounds: 3 })); expect(text).toContain('Plan changed'); expect(text).toContain('Round 3')
  cleanup(); expect(show(card()).text).not.toContain('Round')
})
test('a small card leaves out the seconds, and its label keeps them', () => {
  const { container, button } = show(card(), true); expect(container.querySelector('.numbers')!.textContent).toBe('210k9m'); expect(button.getAttribute('aria-label')).toContain('9m 40s')
})
test('time stops when the agent is over', () => expect(show(finished({ startedAt: NOW - 100_000, endedAt: NOW - 40_000 })).text).toContain('1m 0s'))
test('hostile and endless text stays text, and is cut', () => {
  const { container, text } = show(card({ agentType: `<img src=x onerror=alert(1)>${'x'.repeat(10_000)}`, activity: `<b>${'y'.repeat(10_000)}` }))
  expect(container.querySelector('img, b')).toBeNull(); expect(text).toContain('<img src=x'); expect(text).toContain('…'); expect(text.length).toBeLessThan(400)
})
test('right-to-left text is kept apart from the text around it', () => {
  const { container } = show(card({ agentType: 'מרחבא\u202Eevil', activity: '\u202Emore' }))
  expect([...container.querySelectorAll('bdi')].map((b) => b.textContent)).toEqual(['מרחבאevil', 'more'])
})
test('a run over its limit says so', () => {
  const { button, text } = show(card({ overLimit: 200_000 })); expect(text).toContain('Over your 200k limit'); expect(button.getAttribute('aria-label')).toContain('Over your 200k limit')
})
