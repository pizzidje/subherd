// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { FeedbackItem } from '@subherd/engine/browser'
import { lessonIn } from '../../engine/src/checklist.js'
import { App } from '../src/App.js'
import { board, card, details, FakeBridge, feedback, finished, HOSTILE, NOW, roundDetails, useTheme } from './made-up.js'

beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(() => { cleanup(); vi.useRealTimers(); document.head.replaceChildren() })
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const words = (e: Element) => e.textContent!.replace(/\s+/g, ' ')
const main = () => within(screen.getByRole('main'))
const ITEMS = [feedback(), feedback({ id: 'i2', label: 'Instructions', agentType: 'dev', what: 'It repeated the same step in 3 runs.', evidence: ['r1', 'r2', 'r3'].map((runId) => ({ runId, callIds: [] })) }), feedback({ id: 'i3', label: 'Keep or discard', agentType: 'old', what: 'It did not run in the last 30 days.', evidence: [] })]
async function open(items = ITEMS, set: (b: FakeBridge) => void = () => {}) {
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card()] }], { feedback: items })); set(bridge)
  render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: /^Feedback/ })); await settle(); return bridge
}

test('the icon bar counts what there is to say', async () => {
  await open(); expect(screen.getByRole('button', { name: 'Feedback, 3 items' }).querySelector('.badge')?.textContent).toBe('3'); cleanup()
  await open([feedback()]); expect(screen.getByRole('button', { name: 'Feedback, 1 item' })).toBeTruthy(); cleanup()
  await open([]); expect(screen.getByRole('button', { name: 'Feedback' }).querySelector('.badge')).toBeNull(); expect(screen.getByRole('main').textContent).toBe('Nothing to improve right now.')
})
test('items are grouped by what they are about', async () => {
  await open([...ITEMS, feedback({ id: 'i4', what: 'Second.' })]); expect(main().getAllByRole('region').map((r) => [r.getAttribute('aria-label'), within(r).getAllByRole('listitem').length])).toEqual([['This run', 2], ['Instructions', 1], ['Keep or discard', 1]])
  const first = words(main().getAllByRole('listitem')[0]!); for (const part of ['my-bug-finder', '"Run the tests" failed 3 times.', 'Open the evidence to see why.']) expect(first).toContain(part)
})
test('evidence opens the run with those calls marked, and asks for them', async () => {
  const bridge = await open(ITEMS, (b) => { b.details.set('a1', details({ rounds: [roundDetails(), roundDetails({ index: 1, work: [] })] })) })
  fireEvent.click(main().getByRole('button', { name: 'Evidence' })); await settle()
  const dialog = screen.getByRole('dialog'); expect([...dialog.querySelectorAll('[data-found="true"]')].map(words)).toEqual([expect.stringContaining('Run the cart tests')]); expect(bridge.found.at(-1)).toEqual(['c1'])
  expect(within(dialog).getByRole('tab', { selected: true }).textContent).toBe('Round 1')
  const asked = bridge.asked.length; await settle(3_000); expect(bridge.asked.length - asked).toBeLessThanOrEqual(3)
})
test('several runs each have their own evidence, and an item without any has no button', async () => {
  const bridge = await open(); const [, second, third] = main().getAllByRole('listitem')
  const runs = within(second!).getAllByRole('button', { name: /^Run \d$/ }); expect(runs.map((r) => r.textContent)).toEqual(['Run 1', 'Run 2', 'Run 3']); fireEvent.click(runs[1]!); await settle(); expect(bridge.asked).toEqual(['r2'])
  expect(within(third!).getAllByRole('button').map((b) => b.textContent)).toEqual(['Dismiss'])
})
const lesson = (over: Partial<FeedbackItem> = {}) => feedback({ id: 'l1', label: 'Instructions', what: 'The tests need a build first.', todo: "If it is right, write it in your own words into the agent's instructions or the task you give it.", fromAgent: true, ...over })
test("an agent's own words are marked as such, and lead to the call that failed", async () => {
  const bridge = await open([...ITEMS, lesson()], (b) => { b.details.set('a1', details({ status: 'finished', rounds: [roundDetails({ status: 'finished' })] })) }), [, , item] = main().getAllByRole('listitem')
  expect([...item!.querySelectorAll('p')].map(words)).toEqual(['my-bug-finder', 'The agent wrote: The tests need a build first.', 'Written by the agent. It may repeat text that it read. Check it before you act on it.', "If it is right, write it in your own words into the agent's instructions or the task you give it."])
  expect(main().getAllByText('Written by the agent. It may repeat text that it read. Check it before you act on it.')).toHaveLength(1); expect(main().getAllByText('The agent wrote:')).toHaveLength(1)
  // A screen reader says whose words they are with each button, and the text can't end what stands before it.
  const button = within(item!).getByRole('button', { name: 'Show the run' }); expect(words(document.getElementById(button.getAttribute('aria-describedby')!)!)).toBe('The agent wrote: The tests need a build first.')
  fireEvent.click(button); await settle(); expect(bridge.asked).toEqual(['a1']); expect(bridge.found).toEqual([['c1']])
  expect([...screen.getByRole('dialog').querySelectorAll('[data-found="true"]')].map(words)).toEqual([expect.stringContaining('Run the cart tests')])
})
test('the same words after several runs lead to each of them', async () => {
  const bridge = await open([lesson({ evidence: ['r1', 'r2'].map((runId) => ({ runId, callIds: [`${runId}-c`] })) })]); fireEvent.click(main().getByRole('button', { name: 'Run 2' })); await settle(); expect([bridge.asked, bridge.found]).toEqual([['r2'], [['r2-c']]])
})
test.each(HOSTILE)('a suggestion with %s is plain, cut and in its place', async (_, text) => {
  useTheme(); const what = lessonIn(`[[lesson]] ${text}`)!; await open([lesson({ what }), ITEMS[2]!]); const [item, next] = main().getAllByRole('listitem'), shown = item!.querySelectorAll('bdi')[1]!
  expect(shown.textContent).toBe(what); expect(shown.children).toHaveLength(0); expect(what.length).toBeLessThanOrEqual(301); expect(document.querySelector('main img, main script, main b')).toBeNull(); expect(getComputedStyle(item!).overflowWrap).toBe('anywhere'); expect(words(next!)).toContain('It did not run')
})
test("a dismissed text of an agent is still marked as the agent's", async () => {
  await open([lesson()]); fireEvent.click(main().getByRole('button', { name: /^Dismiss/ })); await settle(250); expect(words(main().getByRole('button', { name: 'Undo' }).parentElement!)).toBe('Dismissed. The agent wrote: The tests need a build first. Undo')
})
test('dismissing hides one item, and Undo brings it back', async () => {
  const bridge = await open(); fireEvent.click(within(main().getAllByRole('listitem')[0]!).getByRole('button', { name: /^Dismiss/ })); await settle(250)
  expect(bridge.dismissals).toEqual([['i1', true]]); expect(main().getAllByRole('listitem')).toHaveLength(2)
  const undo = main().getByRole('button', { name: 'Undo' }); expect(document.activeElement).toBe(undo); expect(words(undo.parentElement!)).toContain('failed 3 times')
  fireEvent.click(undo); await settle(250); expect(bridge.dismissals.at(-1)).toEqual(['i1', false]); expect(main().getAllByRole('listitem')).toHaveLength(3); expect(main().queryByRole('button', { name: 'Undo' })).toBeNull()
})
test('the last item can be brought back too', async () => {
  await open([feedback()]); fireEvent.click(main().getByRole('button', { name: /^Dismiss/ })); await settle(250); expect(words(screen.getByRole('main'))).toContain('Nothing to improve right now.')
  fireEvent.click(main().getByRole('button', { name: 'Undo' })); await settle(250); expect(main().getAllByRole('listitem')).toHaveLength(1)
})
test('a dismissal that cannot be saved is said, and hides nothing', async () => {
  await open(ITEMS, (b) => { b.refuse = true }); fireEvent.click(main().getAllByRole('button', { name: /^Dismiss/ })[0]!); await settle(250)
  expect(screen.getByRole('alert').textContent).toContain('Could not save that change'); expect(main().getAllByRole('listitem')).toHaveLength(3); expect(main().queryByRole('button', { name: 'Undo' })).toBeNull()
})
test('lessons are read again when built-in agents are hidden in another version', async () => {
  const all = ['Explore', 'dev'].map((agentType) => ({ agentType, lessons: [{ kind: 'strength' as const, text: `From ${agentType}` }] })), bridge = await open([], (b) => { b.lessons = all }); expect(screen.getByText('From Explore')).toBeTruthy()
  bridge.lessons = all.slice(1); await act(async () => { await bridge.changeSettings({ hideBuiltIn: true }) }); await settle(); expect(screen.queryByText('From Explore')).toBeNull(); expect(screen.getByText('From dev')).toBeTruthy()
})
test('lessons and scores are shown under their agent, for reading only', async () => {
  await open([], (b) => { b.lessons = [{ agentType: 'qa', score: { average: 4.25, count: 4 }, lessons: [{ kind: 'strength', text: 'Finds the <b>cause</b>' }, { kind: 'weakness', text: 'Skips the mobile view' }] }, { agentType: 'dev', lessons: [{ kind: 'strength', text: 'Small steps' }] }] })
  const region = main().getByRole('region', { name: 'Lessons' }); expect(within(region).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['qa', 'dev'])
  const text = words(region); for (const part of ['4.3 of 5 on average, from 4 scores', 'Does well', 'Finds the <b>cause</b>', 'To improve', 'Skips the mobile view']) expect(text).toContain(part)
  expect(within(region).queryAllByRole('button')).toEqual([]); expect(region.querySelector('b')).toBeNull()
})
test('finished cards have thumbs that can be changed and taken back', async () => {
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card({ id: 'r', agentType: 'busy' })], finished: [finished()] }])); render(<App bridge={bridge} />)
  expect(main().queryByRole('button', { name: /^Good work/ })).toBeNull(); fireEvent.click(main().getByRole('button', { name: /^Finished/ }))
  const up = () => main().getByRole('button', { name: 'Good work by my-bug-finder' }), down = () => main().getByRole('button', { name: 'Poor work by my-bug-finder' }); expect(up().getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(up()); await settle(250); expect(up().getAttribute('aria-pressed')).toBe('true'); expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(down()); await settle(250); expect([up(), down()].map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
  fireEvent.click(down()); await settle(250); expect(down().getAttribute('aria-pressed')).toBe('false'); expect(bridge.ratings).toEqual([['a1', 'up'], ['a1', 'down'], ['a1', null]])
})
test('a finished run can be rated where its work is shown, a running one cannot', async () => {
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card({ id: 'r', agentType: 'busy' })], finished: [finished()] }])); bridge.details.set('a1', details({ status: 'finished', rating: 'down', rounds: [roundDetails({ status: 'finished' })] })); bridge.details.set('r', details({ id: 'r' }))
  render(<App bridge={bridge} />); fireEvent.click(main().getByRole('button', { name: /^Finished/ })); fireEvent.click(main().getByRole('button', { name: /^my-bug-finder/ })); await settle()
  const dialog = within(screen.getByRole('dialog')); expect(dialog.getByRole('button', { name: /^Poor work/ }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(dialog.getByRole('button', { name: /^Good work/ })); await settle(250); expect(bridge.ratings).toEqual([['a1', 'up']]); expect(dialog.getByRole('button', { name: /^Good work/ }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(dialog.getByRole('button', { name: 'Close' })); fireEvent.click(main().getByRole('button', { name: /^busy/ })); await settle(); expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /^Good work/ })).toBeNull()
})
test('a rating that cannot be saved is said and not shown', async () => {
  const bridge = new FakeBridge(board([{ name: 'shop', finished: [finished()] }])); bridge.refuse = true; bridge.details.set('a1', details({ status: 'finished', rounds: [roundDetails({ status: 'finished' })] })); render(<App bridge={bridge} />)
  fireEvent.click(main().getByRole('button', { name: /^Finished/ })); fireEvent.click(main().getByRole('button', { name: /^my-bug-finder/ })); await settle(); const good = () => within(screen.getByRole('dialog')).getByRole('button', { name: /^Good work/ })
  fireEvent.click(good()); await settle(250); expect(good().getAttribute('aria-pressed')).toBe('false'); expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toContain('Could not save')
})

describe('the rating in open details', () => {
  const thumbs = () => { const dialog = within(screen.getByRole('dialog')); return { good: dialog.getByRole('button', { name: /^Good work/ }), poor: dialog.getByRole('button', { name: /^Poor work/ }) } }
  const pressed = () => { const { good, poor } = thumbs(); return [good, poor].flatMap((b, i) => (b.getAttribute('aria-pressed') === 'true' ? [i ? 'poor' : 'good'] : [])).join() || 'none' }
  const alert = () => within(screen.getByRole('dialog')).queryByRole('alert')?.textContent
  /** Details of a finished run: one with a card, or one that only the history knows. */
  async function openRun(isOnBoard = true) {
    const bridge = new FakeBridge(board([{ name: 'shop', running: [card({ id: 'r', agentType: 'busy' })], finished: isOnBoard ? [finished()] : [] }])); bridge.details.set('a1', details({ status: 'finished', rounds: [roundDetails({ status: 'finished' })] }))
    render(<App bridge={bridge} />); await settle(); act(() => bridge.openRun('a1')); await settle(); expect(pressed()).toBe('none'); return bridge
  }
  test.each([['with a card', true], ['that only the history knows', false]])('follows other versions, for a run %s', async (_, isOnBoard) => {
    const bridge = await openRun(isOnBoard)
    for (const [rating, shown] of [['up', 'good'], ['down', 'poor'], [null, 'none']] as const) { bridge.rated('a1', rating); await settle(250); expect(pressed()).toBe(shown) }
    // A long log is not read again when nothing was rated.
    const reads = bridge.asked.length; await settle(5_000); expect(bridge.asked).toHaveLength(reads)
  })
  test('a click shows at once, and nothing older replaces it while it is being saved', async () => {
    const bridge = await openRun(); bridge.saves = []; fireEvent.click(thumbs().good); expect(pressed()).toBe('good')
    bridge.rated('a1', 'down'); await settle(500); expect(pressed()).toBe('good'); bridge.saves[0]!(); await settle(); expect(pressed()).toBe('good'); await settle(1_000); expect(pressed()).toBe('good')
    bridge.rated('a1', 'down'); await settle(250); expect(pressed()).toBe('poor')
  })
  test('a failed save goes back to the saved rating, also when that one is new, and says so', async () => {
    const bridge = await openRun(); bridge.saves = []; fireEvent.click(thumbs().good); bridge.saves[0]!(true); await settle(); expect(pressed()).toBe('none'); expect(alert()).toBe('Could not save that. Try again.')
    fireEvent.click(thumbs().good); bridge.rated('a1', 'down'); await settle(250); expect(pressed()).toBe('good'); bridge.saves[1]!(true); await settle(); expect(pressed()).toBe('poor'); expect(alert()).toBe('Could not save that. Try again.')
    fireEvent.click(thumbs().good); bridge.saves[2]!(); await settle(250); expect(pressed()).toBe('good'); expect(alert()).toBeUndefined()
  })
  test('quick clicks end on the last one', async () => {
    const bridge = await openRun(); bridge.saves = []; fireEvent.click(thumbs().good); expect(pressed()).toBe('good'); fireEvent.click(thumbs().poor); expect(pressed()).toBe('poor'); fireEvent.click(thumbs().poor); expect(pressed()).toBe('none')
    expect(bridge.ratings).toEqual([['a1', 'up'], ['a1', 'down'], ['a1', null]]); for (const end of bridge.saves) { end(); await settle(250); expect(pressed()).toBe('none') }
  })
  test('when only the last of two quick clicks fails, the one before it stays', async () => {
    const bridge = await openRun(); bridge.saves = []; fireEvent.click(thumbs().good); fireEvent.click(thumbs().poor); bridge.saves[0]!(); await settle(250); expect(pressed()).toBe('poor'); expect(alert()).toBeUndefined()
    bridge.saves[1]!(true); await settle(); expect(pressed()).toBe('good'); expect(alert()).toBe('Could not save that. Try again.')
  })
  test('one failed look is made up for a little later, and a second one is not', async () => {
    const bridge = await openRun(); bridge.misses = 1; bridge.rated('a1', 'up'); await settle(250); expect(pressed()).toBe('none'); await settle(1_500); expect(pressed()).toBe('good')
    bridge.misses = 5; bridge.rated('a1', 'down'); const reads = bridge.asked.length; for (let i = 0; i < 10; i++) await settle(1_000); expect(bridge.asked).toHaveLength(reads + 2); expect(pressed()).toBe('good')
  })
})
