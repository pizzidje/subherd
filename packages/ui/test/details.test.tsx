// @vitest-environment happy-dom
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { lessonIn } from '../../engine/src/checklist.js'
import { noteText } from '../../engine/src/details.js'
import { App } from '../src/App.js'
import { board, card, details, FakeBridge, finished, HOSTILE, NOW, past, roundDetails, useTheme } from './made-up.js'

beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(() => { cleanup(); vi.useRealTimers(); document.head.replaceChildren() })
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
async function open(d = details(), c = card()) {
  const bridge = new FakeBridge(board([{ name: 'shop', running: c.over ? [] : [c], finished: c.over ? [c] : [] }])); bridge.details.set(d.id, d)
  render(<App bridge={bridge} />); if (c.over) fireEvent.click(screen.getByRole('button', { name: /^Finished/ }))
  const opener = within(screen.getByRole('main')).getByRole('button', { name: /^my-bug-finder/ }); opener.focus(); fireEvent.click(opener); await settle()
  return { bridge, opener, dialog: screen.getByRole('dialog') }
}
const words = (e: Element) => e.textContent!.replace(/\s+/g, ' ')
const cancel = (dialog: HTMLElement) => fireEvent(dialog, createEvent('cancel', dialog, { cancelable: true }))

test('a click opens the work: what was asked, said and done, newest first', async () => {
  // Without a list of steps there is only the work.
  const { dialog } = await open(details({ rounds: [roundDetails({ checklist: undefined })] })); const work = within(dialog).getByRole('region', { name: 'Work' })
  expect(words(dialog)).toContain('Fix the cart total')
  const items = within(work).getAllByRole('listitem').map(words)
  expect(items).toHaveLength(3); expect(items[0]).toContain('Editing cart.ts'); expect(items[0]).toContain('now'); expect(items[1]).toContain('Run the cart tests'); expect(items[1]).toContain('failed'); expect(items[1]).toContain('5s'); expect(items[2]).toContain('The total is wrong.')
})
test('shows the step, checklist, tokens by kind, tools, files and errors', async () => {
  const { dialog } = await open(); const text = words(dialog)
  for (const part of ['Input1k', 'Output20k', 'Cache read300k', 'Cache write5k', 'At least: Claude Code does not log every request.', 'Bash2, 1 failed', 'Edit1', '/work/shop/cart.ts', '9m 40s']) expect(text).toContain(part)
  const steps = [...within(dialog).getByRole('region', { name: 'Steps' }).querySelectorAll<HTMLElement>('.steps > li')]; expect(steps.map((s) => s.dataset.state)).toEqual(['done', 'current']); expect(steps[0]!.textContent).toContain('done')
})
test('takes focus, closes with Escape and gives focus back', async () => {
  const { dialog, opener } = await open(); expect(dialog.contains(document.activeElement)).toBe(true)
  cancel(dialog); expect(screen.queryByRole('dialog')).toBeNull(); expect(document.activeElement).toBe(opener)
})
/** The app, with a run asked for from outside the page, as VS Code's side bar does. */
async function fromOutside(b: ReturnType<typeof board>, id = 'a1') {
  const bridge = new FakeBridge(b); for (const run of ['a1', 'b1']) bridge.details.set(run, details({ id: run })); render(<App bridge={bridge} />); await settle()
  const ask = async (run: string) => { act(() => bridge.openRun(run)); await settle() }; await ask(id); return { bridge, ask }
}
const focused = () => document.activeElement!.getAttribute('aria-label')?.split(',')[0]
const leave = () => cancel(screen.getByRole('dialog'))
const two = [card(), card({ id: 'b1', agentType: 'helper' })]
test('a run opened from outside the page gives the focus to its card', async () => {
  const { ask } = await fromOutside(board([{ name: 'shop', running: two }]), 'b1'); leave(); expect(focused()).toBe('helper')
  // What had the focus before is not where the user came from.
  await ask('a1'); leave(); expect(focused()).toBe('my-bug-finder')
  // The same when another run was open, from a card.
  fireEvent.click(document.activeElement!); await settle(); await ask('b1'); leave(); expect(focused()).toBe('helper')
})
test.each([['Mascots', '.worker'], ['History', '.run']])('a run opened from outside gives the focus to its place in %s', async (view, place) => {
  const { bridge, ask } = await fromOutside(board([{ name: 'shop', running: two }])); leave(); bridge.history = [past({ id: 'b1', agentType: 'helper' })]
  fireEvent.click(screen.getByRole('button', { name: view })); await settle(); await ask('b1'); leave(); expect(document.activeElement!.matches(place)).toBe(true); expect(document.activeElement!.textContent).toContain('helper')
})
test('a run opened from another one, that was opened from outside, still gives the focus to its own card', async () => {
  const { bridge } = await fromOutside(board([{ name: 'shop', running: [...two, card({ id: 'c1', agentType: 'third' })] }])); leave(); expect(focused()).toBe('my-bug-finder')
  bridge.details.set('b1', details({ id: 'b1', nested: [{ id: 'c1', agentType: 'third', title: 'Look things up', status: 'working' }] })); bridge.details.set('c1', details({ id: 'c1' }))
  act(() => bridge.openRun('b1')); await settle(); fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /third/ })); await settle(); leave(); expect(focused()).toBe('third')
})
test.each([[false, 'nothing'], [true, 'its card']])('when details close because the connection is lost, with the focus in the page: %s, the focus goes to %s', async (inPage) => {
  const bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card()] }])), { lost: 'Gone' }); bridge.details.set('a1', details()); render(<App bridge={bridge} />)
  const opener = within(screen.getByRole('main')).getByRole('button', { name: /^my-bug-finder/ }); opener.focus(); fireEvent.click(opener); await settle()
  const focus = vi.spyOn(HTMLElement.prototype, 'focus'), close = vi.spyOn(HTMLDialogElement.prototype, 'close'), has = vi.spyOn(document, 'hasFocus').mockReturnValue(inPage)
  act(() => bridge.connect('lost')); expect(screen.queryByRole('dialog')).toBeNull(); const calls = [focus.mock.calls.length > 0, close.mock.calls.length > 0]; for (const spy of [focus, close, has]) spy.mockRestore()
  expect(calls).toEqual([inPage, inPage]); if (inPage) expect(document.activeElement).toBe(opener)
})
test('details that the user closes give the focus to the card, also when the page is about to get the focus', async () => {
  await fromOutside(board([{ name: 'shop', running: two }])); const has = vi.spyOn(document, 'hasFocus').mockReturnValue(false); leave(); has.mockRestore(); expect(focused()).toBe('my-bug-finder')
})
test('a run without a card gives the focus to the view that is shown', async () => {
  await fromOutside(board([{ name: 'shop', running: [card()], finished: [finished({ id: 'b1' })] }]), 'b1'); leave(); expect(focused()).toBe('Agents')
})
test('when the card has gone meanwhile, the focus goes to where the run is now, or to the view', async () => {
  const { bridge, dialog } = await open(); fireEvent.click(within(dialog).getByRole('button', { name: 'Close' })); fireEvent.click(document.activeElement!); await settle()
  // In another project it is a new card.
  act(() => bridge.send(board([{ name: 'site', running: [card()] }]))); await settle(1_000); leave(); expect(focused()).toBe('my-bug-finder')
  fireEvent.click(document.activeElement!); await settle(); act(() => bridge.send(board([{ name: 'site', running: [card({ id: 'z', agentType: 'other' })] }]))); await settle(1_000); leave(); expect(focused()).toBe('Agents')
})
test('closes with its button and with a click beside it', async () => {
  const { dialog, opener } = await open(); fireEvent.click(within(dialog).getByRole('button', { name: 'Close' })); expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(opener); await settle(); fireEvent.click(screen.getByRole('dialog')); expect(screen.queryByRole('dialog')).toBeNull()
})
test('rounds are tabs, newest first', async () => {
  const { dialog } = await open(details({ rounds: [roundDetails({ request: 'First task' }), roundDetails({ index: 1, request: 'Second task' })] }))
  const tabs = within(dialog).getAllByRole('tab'); expect(tabs.map((t) => t.textContent)).toEqual(['Round 2', 'Round 1']); expect(words(dialog)).toContain('Second task')
  fireEvent.click(tabs[1]!); expect(words(dialog)).toContain('First task'); expect(words(dialog)).not.toContain('Second task'); expect(tabs[1]!.getAttribute('aria-selected')).toBe('true')
  tabs[1]!.focus(); fireEvent.keyDown(tabs[1]!, { key: 'ArrowLeft' }); expect(document.activeElement).toBe(tabs[0]); expect(words(dialog)).toContain('Second task')
})
test('follows a running agent once a second, and leaves a finished one alone', async () => {
  const { bridge, dialog } = await open(); const before = bridge.asked.length
  bridge.details.set('a1', details({ rounds: [roundDetails({ work: [{ kind: 'said', at: NOW, text: 'Found it.', step: 2 }] })] })); await settle(3_000)
  expect(words(dialog)).toContain('Found it.'); expect(bridge.asked.length - before).toBeGreaterThanOrEqual(2); expect(bridge.asked.length - before).toBeLessThanOrEqual(3)
  cleanup(); const over = await open(details({ status: 'finished', rounds: [roundDetails({ status: 'finished' })] }), finished()); const asked = over.bridge.asked.length; await settle(5_000); expect(over.bridge.asked).toHaveLength(asked)
})
test('a nested agent opens in turn', async () => {
  const { bridge, dialog, opener } = await open(details({ nested: [{ id: 'b1', agentType: 'helper', title: 'Look things up', status: 'finished' }] })); bridge.details.set('b1', details({ id: 'b1', agentType: 'helper', title: 'Look things up' }))
  const nested = within(dialog).getByRole('button', { name: /helper/ }); nested.focus(); fireEvent.click(nested); await settle(); expect(screen.getByRole('heading', { name: 'helper' })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('dialog')); cancel(screen.getByRole('dialog')); expect(document.activeElement).toBe(opener)
})
test('a report is plain text, and a long one is shortened first', async () => {
  const { dialog } = await open(details({ status: 'finished', rounds: [roundDetails({ status: 'finished', result: `<script>alert(1)</script>${'r'.repeat(200_000)}` })] }), finished())
  const result = within(dialog).getByRole('region', { name: 'Result' }); expect(dialog.querySelector('script')).toBeNull(); expect(result.textContent).toContain('<script>alert(1)</script>')
  expect(result.textContent!.length).toBeLessThan(5_200); fireEvent.click(within(result).getByRole('button', { name: 'Show all' })); expect(result.textContent!.length).toBeGreaterThan(200_000)
})
test('says when the log is gone, when a run is unknown and when reading fails', async () => {
  const gone = await open(details({ status: 'finished', fromLog: false, rounds: [roundDetails({ status: 'finished', work: [], checklist: undefined, tools: [], files: [], errors: [], tokensOverTime: [], request: undefined })] }), finished())
  expect(words(gone.dialog)).toContain('Claude Code has removed this log. These are the saved numbers.'); cleanup()
  expect(words((await open(details({ id: 'other' }))).dialog)).toContain('This run can no longer be found.'); cleanup()
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card()] }])); bridge.getDetails = async () => { throw new Error('no') }; render(<App bridge={bridge} />)
  fireEvent.click(within(screen.getByRole('main')).getByRole('button')); await settle(); expect(words(screen.getByRole('dialog'))).toContain('Could not read this run.')
})
test('says how much earlier work is left out', async () => { expect(words((await open(details({ rounds: [roundDetails({ earlier: 1_200, checklist: undefined })] }))).dialog)).toContain('1,200 earlier entries are not shown') })
test('the same error or message twice is shown twice', async () => {
  const complaint = vi.spyOn(console, 'error').mockImplementation(() => {}); const said = { kind: 'said' as const, at: NOW, text: 'Again.' }, error = roundDetails().errors[0]!
  const { dialog } = await open(details({ rounds: [roundDetails({ checklist: undefined, work: [said, said], errors: [error, { ...error, callId: 'c9' }] })] }))
  expect(within(dialog).getAllByText('Again.')).toHaveLength(2); expect(within(within(dialog).getByRole('region', { name: 'Errors' })).getAllByText('Run the cart tests')).toHaveLength(2)
  expect(complaint).not.toHaveBeenCalled(); complaint.mockRestore()
})
test('a very long step wraps instead of widening the details', async () => {
  useTheme(); const step = 'x'.repeat(2_000); const { dialog } = await open(details({ rounds: [roundDetails({ checklist: { steps: [step, step], current: 2, revised: false } })] }))
  const shown = within(dialog).getAllByText(step); expect(shown).toHaveLength(2); for (const e of shown) { const { overflowWrap, minWidth } = getComputedStyle(e); expect({ overflowWrap, minWidth }).toEqual({ overflowWrap: 'anywhere', minWidth: '0' }) }
})

const NOTE = 'Subherd told it that "Run the cart tests" has failed 3 times.'
const noted = () => roundDetails({ checklist: undefined, work: [{ kind: 'said', at: NOW - 70_000, text: 'The total is wrong.' }, { kind: 'did', at: NOW - 65_000, endedAt: NOW - 60_000, callId: 'c1', tool: 'Bash', text: 'Run the cart tests', failed: true }, { kind: 'note', at: NOW - 59_000, text: NOTE }] })
test('a note is a line of its own, neither said nor done by the agent, and says so in words', async () => {
  const { dialog } = await open(details({ rounds: [noted()] })), items = within(within(dialog).getByRole('region', { name: 'Work' })).getAllByRole('listitem')
  expect(items.map((i) => i.className)).toEqual(['note', 'did', 'said']); expect(words(items[0]!)).toContain(NOTE); expect(items[0]!.querySelector('.took')!.textContent).toBe('note'); expect(items[0]!.dataset.failed).toBe('false')
  for (const other of items.slice(1)) expect(other.querySelector('.took')!.textContent).not.toContain('note')
})
test.each(HOSTILE)('a note about a call with %s is plain, cut and one line of the work', async (_, bad) => {
  useTheme(); const text = noteText({ name: 'Bash', about: bad }), { dialog } = await open(details({ rounds: [roundDetails({ checklist: undefined, work: [{ kind: 'note', at: NOW, text }] })] }))
  const items = within(within(dialog).getByRole('region', { name: 'Work' })).getAllByRole('listitem'), shown = items[0]!.querySelector('bdi')!; expect(items).toHaveLength(1)
  expect(shown.textContent).toMatch(/^Subherd told it that "[^\p{C}]{1,201}" has failed 3 times\.$/u); expect(shown.children).toHaveLength(0); expect(dialog.querySelector('img, script, b')).toBeNull(); expect(items[0]!.querySelector('.took')!.textContent).toBe('note')
})
test('what would have helped is a part of its own, and says who wrote it', async () => {
  const lesson = 'The tests need `npm run build` first.', part = (dialog: HTMLElement) => within(dialog).queryByRole('region', { name: 'What would have helped' })
  const { dialog } = await open(details({ lesson, rounds: [noted()] })); expect([...part(dialog)!.querySelectorAll('p')].map(words)).toEqual([`The agent wrote: ${lesson}`, 'Written by the agent. It may repeat text that it read. Check it before you act on it.']); cleanup()
  // It is saved with the numbers, so it stays when the log is gone.
  const gone = await open(details({ lesson, status: 'finished', fromLog: false, rounds: [roundDetails({ status: 'finished', work: [], checklist: undefined, request: undefined })] }), finished()); expect(words(part(gone.dialog)!)).toContain(lesson); cleanup()
  expect(part((await open()).dialog)).toBeNull()
})
test.each(HOSTILE)('a lesson with %s is plain, cut and in its place', async (_, text) => {
  useTheme(); const lesson = lessonIn(`[[lesson]] ${text}`)!; expect(lesson.length).toBeLessThanOrEqual(301)
  const { dialog } = await open(details({ lesson })), part = within(dialog).getByRole('region', { name: 'What would have helped' }), shown = part.querySelector('bdi')!
  expect(shown.textContent).toBe(lesson); expect(shown.children).toHaveLength(0); expect(dialog.querySelector('img, script, b')).toBeNull(); expect(getComputedStyle(shown.closest('p')!).overflowWrap).toBe('anywhere')
  expect(words(part)).toMatch(/^What would have helped ?The agent wrote: .*Written by the agent\. It may repeat text that it read\. Check it before you act on it\.$/)
})
test('a long task is not cut in the middle of an emoji', async () => { await open(details({ rounds: [roundDetails({ request: `${'q'.repeat(399)}🦊b` })] })); expect(screen.getByRole('region', { name: 'Task' }).textContent).toBe(`Task${'q'.repeat(399)}…Show all`) })

const stepsIn = (dialog: HTMLElement) => within(within(dialog).getByRole('region', { name: 'Steps' }))
const walk = (dialog: HTMLElement, step: number) => within(dialog).queryByRole('group', { name: `Step ${step}` })
const walked = (dialog: HTMLElement, step: number) => within(walk(dialog, step)!).queryAllByRole('listitem').map(words)
const did = (over: object) => ({ kind: 'did' as const, at: NOW, callId: 'c3', tool: 'Bash', text: 'Check the types', failed: false, step: 2, ...over })

test('the step that the agent is on is open, and shows live what it does and with what', async () => {
  const { bridge, dialog } = await open(), round = roundDetails(); expect(stepsIn(dialog).getByRole('button', { name: /^Write tests/ }).getAttribute('aria-expanded')).toBe('true')
  expect(walk(dialog, 1)).toBeNull(); expect(walked(dialog, 2)).toHaveLength(1); expect(walked(dialog, 2)[0]).toContain('Edit · /work/shop/cart.ts'); expect(words(walk(dialog, 2)!)).not.toContain('Working out')
  const work = round.work.map((w) => (w.kind === 'did' && w.tool === 'Edit' ? { ...w, endedAt: w.at + 2_000, lines: { added: 12, removed: 3 } } : w))
  bridge.details.set('a1', details({ rounds: [{ ...round, work }] })); await settle(1_000); expect(walked(dialog, 2)[0]).toContain('Edit · /work/shop/cart.ts · +12 −3 lines'); expect(words(walk(dialog, 2)!)).toContain('Working out what to do next')
  bridge.details.set('a1', details({ rounds: [{ ...round, work: [...work, did({ at: Date.now(), target: 'npx' })] }] })); await settle(1_000)
  // In the order it happens, the newest at the end.
  expect(walked(dialog, 2)).toHaveLength(2); expect(walked(dialog, 2)[1]).toContain('Check the types'); expect(walked(dialog, 2)[1]).toContain('Bash · npx'); expect(walked(dialog, 2)[1]).toMatch(/now, \ds$/)
  await settle(3_000); expect(walked(dialog, 2)[1]).toMatch(/now, 4s$/)
})
test('it moves along with the agent, until the user opens another step', async () => {
  const { bridge, dialog } = await open(), steps = ['Read the brief', 'Write tests', 'Check it', 'Report'], reach = async (current: number) => { bridge.details.set('a1', details({ rounds: [roundDetails({ checklist: { steps, current, revised: false } })] })); await settle(1_000) }
  const openOnes = () => [1, 2, 3, 4].filter((n) => walk(dialog, n)), click = (name: RegExp) => fireEvent.click(stepsIn(dialog).getByRole('button', { name }))
  await reach(2); expect(openOnes()).toEqual([2]); await reach(3); expect(openOnes()).toEqual([3]); expect(words(walk(dialog, 3)!)).toContain('Starting this step')
  click(/^Read the brief/); expect(openOnes()).toEqual([1]); expect(walked(dialog, 1)).toHaveLength(2); await reach(4); expect(openOnes()).toEqual([1])
  click(/^Report/); expect(openOnes()).toEqual([4]); await reach(3); expect(openOnes()).toEqual([3])
  click(/^Check it/); expect(openOnes()).toEqual([]); await reach(4); expect(openOnes()).toEqual([]); click(/^Report/); expect(openOnes()).toEqual([4])
})
test('a long step shows its newest work, and the rest when asked', async () => {
  const work = Array.from({ length: 20 }, (_, i) => did({ at: NOW + i, endedAt: NOW + i, callId: `n${i}`, text: `Call ${i}.` })), { dialog } = await open(details({ rounds: [roundDetails({ work })] }))
  expect(walked(dialog, 2).map((t) => /Call \d+\./.exec(t)![0])).toEqual([12, 13, 14, 15, 16, 17, 18, 19].map((i) => `Call ${i}.`))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Show 12 earlier' })); expect(walked(dialog, 2)).toHaveLength(20)
})
test('steps that are done say how much they took, but not when some of it is missing', async () => {
  const { dialog } = await open(); expect(words(stepsIn(dialog).getByRole('button', { name: /^Read the brief/ }))).toBe('Read the brief 1 tool call, 10s done'); cleanup()
  const cut = await open(details({ rounds: [roundDetails({ earlier: 7 })] })); expect(words(stepsIn(cut.dialog).getByRole('button', { name: /^Read the brief/ }))).toBe('Read the brief done')
})
test('each step has a container of its own, and an arrow only if it can be opened', async () => {
  useTheme(); const list = { steps: ['a', 'b', 'c'], current: 2, revised: false }, { dialog } = await open(details({ rounds: [roundDetails({ checklist: list })] })), rows = [...dialog.querySelectorAll('.steps > li')]
  const back = (e: Element) => getComputedStyle(e).backgroundColor || getComputedStyle(e).background; expect(back(rows[0]!)).not.toBe(back(rows[2]!)); expect(getComputedStyle(rows[2]!).boxShadow).toContain('inset'); expect(getComputedStyle(rows[1]!).marginTop).toBe('6px')
  expect(rows.map((r) => r.firstElementChild!.matches('button'))).toEqual([true, true, false])
})
test('steps to come and steps of a run without its log cannot be opened', async () => {
  const list = { steps: ['a', 'b', 'c'], current: 2, revised: false }, { dialog } = await open(details({ rounds: [roundDetails({ checklist: list, work: [] })] })); expect(stepsIn(dialog).getAllByRole('button')).toHaveLength(2)
  cleanup(); const gone = await open(details({ fromLog: false, rounds: [roundDetails({ checklist: list })] })); expect(stepsIn(gone.dialog).queryAllByRole('button')).toEqual([]); expect(walk(gone.dialog, 2)).toBeNull()
})
test('in a run that is over all steps are closed at first, and one that was stopped says where', async () => {
  const over = (status: 'finished' | 'stopped') => open(details({ status, rounds: [roundDetails({ status })] }), finished({ status })), first = await over('finished')
  expect(stepsIn(first.dialog).getAllByRole('button').map((b) => [b.getAttribute('aria-expanded'), /\S+$/.exec(words(b))![0]])).toEqual([['false', 'done'], ['false', 'done']])
  fireEvent.click(stepsIn(first.dialog).getByRole('button', { name: /^Write tests/ })); expect(walked(first.dialog, 2)).toHaveLength(1); cleanup()
  expect(words(stepsIn((await over('stopped')).dialog).getByRole('button', { name: /^Write tests/ }))).toContain('stopped here')
})
test('while one of several calls still runs, the agent is not said to think', async () => {
  const { dialog } = await open(details({ rounds: [roundDetails({ work: [did({ callId: 'slow' }), did({ callId: 'quick', endedAt: NOW })] })] })); expect(walked(dialog, 2)).toHaveLength(2); expect(words(walk(dialog, 2)!)).not.toContain('Working out')
})
test('before the first step all the work is shown', async () => {
  const { dialog } = await open(details({ rounds: [roundDetails({ checklist: { steps: ['a', 'b'], current: 0, revised: false } })] })), work = within(dialog).getByRole('region', { name: 'Work' })
  expect(within(work).getAllByRole('listitem')).toHaveLength(3); expect(within(work).queryByRole('button')).toBeNull()
})
test('an opened step that a new plan puts after the current one closes, and the agent is followed again', async () => {
  const { bridge, dialog } = await open(), plan = async (current: number, ...steps: string[]) => { bridge.details.set('a1', details({ rounds: [roundDetails({ checklist: { steps, current, revised: true } })] })); await settle(1_000) }
  fireEvent.click(stepsIn(dialog).getByRole('button', { name: /^Read the brief/ })); await plan(1, 'Look around', 'Read the brief'); expect(walk(dialog, 2)).toBeNull(); expect(walk(dialog, 1)).toBeTruthy()
  await plan(2, 'Look around', 'Read the brief'); expect(walk(dialog, 2)).toBeTruthy()
})
test('a stopped run that goes on is followed again, unless the user closed its steps', async () => {
  const run = (status: 'stopped' | 'working') => details({ status, rounds: [roundDetails({ status })] }), goOn = async (bridge: FakeBridge) => { bridge.details.set('a1', run('working')); bridge.send(board([{ name: 'shop', running: [card()] }])); await settle(1_500) }
  const one = await open(run('stopped'), finished({ status: 'stopped' })); expect(walk(one.dialog, 2)).toBeNull(); await goOn(one.bridge); expect(walk(one.dialog, 2)).toBeTruthy(); cleanup()
  const two = await open(run('stopped'), finished({ status: 'stopped' })), button = stepsIn(two.dialog).getByRole('button', { name: /^Write tests/ }); fireEvent.click(button); fireEvent.click(button); await goOn(two.bridge); expect(walk(two.dialog, 2)).toBeNull()
})
test('the focus stays in the details when the steps go away, and when the rest of a step is shown', async () => {
  const { bridge, dialog } = await open(), button = stepsIn(dialog).getByRole('button', { name: /^Read the brief/ }); button.focus()
  bridge.details.set('a1', details({ rounds: [roundDetails(), roundDetails({ index: 1, checklist: undefined })] })); await settle(1_000); expect(button.isConnected).toBe(false); expect(dialog.contains(document.activeElement)).toBe(true); cleanup()
  const many = await open(details({ rounds: [roundDetails({ work: Array.from({ length: 20 }, (_, i) => did({ endedAt: NOW, callId: `n${i}` })) })] })), more = within(many.dialog).getByRole('button', { name: 'Show 12 earlier' }); more.focus(); fireEvent.click(more); expect(many.dialog.contains(document.activeElement)).toBe(true)
})
test('only a step whose start is not there says that some may be missing', async () => {
  const work = [did({ step: 1, callId: 'x', endedAt: NOW }), did({ step: 2, callId: 'y', endedAt: NOW + 1_000 }), did({ step: 3, callId: 'z' })], list = { steps: ['a', 'b', 'c'], current: 3, revised: false }
  const { dialog } = await open(details({ rounds: [roundDetails({ earlier: 7, checklist: list, work })] })), said = (name: RegExp) => words(stepsIn(dialog).getByRole('button', { name })); expect(said(/^a/)).toBe('a done'); expect(said(/^b/)).toBe('b 1 tool call, 1s done')
  expect(words(walk(dialog, 3)!)).not.toContain('missing'); fireEvent.click(stepsIn(dialog).getByRole('button', { name: /^a/ })); expect(words(walk(dialog, 1)!)).toContain('Earlier entries may be missing'); cleanup()
  const begun = await open(details({ rounds: [roundDetails({ earlier: 7, checklist: list, work: work.slice(0, 2) })] })); expect(words(walk(begun.dialog, 3)!)).toBe('Starting this step')
})
test('a failed edit has changed no lines', async () => { const { dialog } = await open(details({ rounds: [roundDetails({ work: [did({ tool: 'Edit', target: '/a.ts', endedAt: NOW, failed: true, lines: { added: 4, removed: 1 } })] })] })); expect(walked(dialog, 2)[0]).toContain('Edit · /a.ts'); expect(walked(dialog, 2)[0]).not.toContain('lines') })
test('everything the agent did is one click away', async () => {
  const { dialog } = await open(), all = () => within(within(dialog).getByRole('region', { name: 'All work' })), button = () => all().getByRole('button'); expect(all().queryAllByRole('listitem')).toEqual([])
  fireEvent.click(button()); expect(button().textContent).toBe('Hide'); expect(all().getAllByRole('listitem')).toHaveLength(3); expect(words(all().getAllByRole('listitem')[0]!)).toContain('Editing cart.ts'); fireEvent.click(button()); expect(all().queryAllByRole('listitem')).toEqual([])
})
test('a step that the user opens comes into view once it is there, and one that opens by itself moves nothing', async () => {
  const { bridge, dialog } = await open(), seen: string[] = [], had = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = function (this: Element) { seen.push(words(this)) }
  try {
    bridge.details.set('a1', details({ rounds: [roundDetails({ checklist: { steps: ['Read the brief', 'Write tests', 'Check it'], current: 3, revised: false } })] })); await settle(1_000); expect(seen).toEqual([])
    fireEvent.click(stepsIn(dialog).getByRole('button', { name: /^Read the brief/ }))
  } finally { Element.prototype.scrollIntoView = had }
  expect(seen).toHaveLength(1); expect(seen[0]).toContain('Run the cart tests'); expect(seen[0]).not.toContain('Editing cart.ts')
})
test('a picked step stays the same one after a new plan, and when it is gone the agent is followed again without losing the focus', async () => {
  const { bridge, dialog } = await open(), plan = async (...steps: string[]) => { bridge.details.set('a1', details({ rounds: [roundDetails({ checklist: { steps, current: steps.length, revised: true }, work: [] })] })); await settle(1_000) }
  const button = stepsIn(dialog).getByRole('button', { name: /^Read the brief/ }); button.focus(); fireEvent.click(button)
  await plan('Look around', 'Read the brief', 'Fix it'); expect(words(walk(dialog, 2)!)).toContain('The log shows no work for this step.')
  await plan('Look around', 'Fix it'); expect(walk(dialog, 2)!.closest('li')!.textContent).toContain('Fix it'); expect(dialog.contains(document.activeElement)).toBe(true)
  await plan('Look around', 'Read the brief', 'Fix it'); expect(walk(dialog, 2)).toBeNull(); expect(walk(dialog, 3)).toBeTruthy()
})
test.each([true, false])('when the button with the focus goes away, the keyboard stays here only if it was here (%s)', async (here) => {
  const { bridge, dialog } = await open(), button = stepsIn(dialog).getByRole('button', { name: /^Read the brief/ }); button.focus()
  const has = vi.spyOn(document, 'hasFocus').mockReturnValue(here), focus = vi.spyOn(HTMLElement.prototype, 'focus')
  try { bridge.details.set('a1', details({ rounds: [roundDetails({ checklist: { steps: ['Another', 'Plan'], current: 1, revised: true } })] })); await settle(1_000); expect(button.isConnected).toBe(false); expect(focus.mock.calls).toHaveLength(here ? 1 : 0) } finally { has.mockRestore(); focus.mockRestore() }
})
