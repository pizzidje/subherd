// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App, type Memory } from '../src/App.js'
import { ErrorScreen } from '../src/ErrorScreen.js'
import { board, card, details, FakeBridge, feedback, finished, NOW, past, roundDetails, theme, useTheme } from './made-up.js'

beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(() => { cleanup(); vi.useRealTimers(); document.head.replaceChildren() })
const many = (n: number, make = card) => Array.from({ length: n }, (_, i) => make({ id: `c${i}`, agentType: `agent-${i}` }))
const main = () => within(screen.getByRole('main'))
const names = () => main().queryAllByRole('button').filter((b) => b.matches('.card, .worker')).map((b) => b.getAttribute('aria-label')?.split(',')[0]).filter(Boolean)

test('the header sums up', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: many(4) }]))} />)
  const text = screen.getByRole('banner').textContent!.replace(/\s+/g, ' ')
  expect(text).toContain('Running 4'); expect(text).toContain('Today at least 1.2M tokens'); expect(text).not.toMatch(/\$|API.price/)
})
test('hidden built-in agents are not counted as running, and the header says how many there are', () => {
  const b = board([{ name: 'shop', running: [card({ isBuiltIn: true }), card({ id: 'b' })], finished: [finished({ id: 'f', isBuiltIn: true })] }, { name: 'site', running: [card({ id: 'c', isBuiltIn: true })] }]), bridge = new FakeBridge(b); bridge.settings = { ...bridge.settings, hideBuiltIn: true }
  useTheme(); render(<App bridge={bridge} />); const header = screen.getByRole('banner'), counts = () => within(screen.getByRole('group', { name: 'Projects' })).getAllByRole('button').map((r) => r.textContent)
  expect(header.textContent).toContain('Running 1, 2 hidden'); expect(header.textContent).not.toContain('Running 3'); const hidden = within(header).getByText(/2 hidden/); expect(hidden.className).toBe('quiet'); expect(hidden.closest('[aria-hidden]')).toBeNull(); expect(within(header).getByText('Running 1').tagName).toBe('STRONG')
  expect(counts()).toEqual(['All projects1', 'shop1']); fireEvent.click(screen.getByRole('checkbox', { name: 'Hide built-in agents' })); expect(header.textContent).toContain('Running 3'); expect(header.textContent).not.toContain('hidden'); expect(counts()).toEqual(['All projects3', 'shop2', 'site1'])
})
test('a project with only hidden agents is not in the side panel, one with a finished agent stays, and the choice of one that goes ends', () => {
  const b = board([{ name: 'own', finished: [finished({ id: 'o' })] }, { name: 'ran', finished: [finished({ id: 'f', isBuiltIn: true })] }, { name: 'runs', running: [card({ isBuiltIn: true })] }]), rows = () => within(screen.getByRole('group', { name: 'Projects' })).getAllByRole('button').map((r) => [r.textContent, r.getAttribute('aria-pressed')])
  render(<App bridge={new FakeBridge(b)} />); const hide = () => fireEvent.click(screen.getByRole('checkbox', { name: 'Hide built-in agents' })); fireEvent.click(screen.getByRole('button', { name: /^runs/ })); expect(rows()).toEqual([['All projects1', 'false'], ['own0', 'false'], ['ran0', 'false'], ['runs1', 'true']])
  hide(); expect(rows()).toEqual([['All projects0', 'true'], ['own0', 'false']]); fireEvent.click(screen.getByRole('button', { name: 'Mascots' })); expect(rows()).toHaveLength(2); hide(); expect(rows()).toHaveLength(4)
})
test('projects are grouped, with finished agents behind a closed row', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: [card({ agentType: 'one' })], finished: many(12, finished), finishedCount: 15 }, { name: 'site', running: [card({ id: 'b', agentType: 'two' })] }]))} />)
  const shop = screen.getByRole('region', { name: 'shop' }); const row = within(shop).getByRole('button', { name: 'Finished (15)' })
  expect(within(screen.getByRole('region', { name: 'site' })).getByRole('button').getAttribute('aria-label')).toMatch(/^two/)
  expect(names()).toEqual(['one', 'two']); expect(row.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(row)
  expect(names()).toHaveLength(14); expect(shop.textContent).toContain('3 more in History')
})
test('more than 12 running agents get small cards', () => {
  const bridge = new FakeBridge(board([{ name: 'shop', running: many(12) }])); const { container } = render(<App bridge={bridge} />)
  expect(container.querySelectorAll('.card.small')).toHaveLength(0)
  act(() => { bridge.send(board([{ name: 'shop', running: many(13) }])); vi.advanceTimersByTime(250) }); expect(container.querySelectorAll('.card.small')).toHaveLength(13)
})
test('filters by project and hides built-in agents', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: [card({ agentType: 'mine' }), card({ id: 'b', agentType: 'Explore', isBuiltIn: true })] }, { name: 'site', running: [card({ id: 'c', agentType: 'other' })] }]))} />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Hide built-in agents' })); expect(names()).toEqual(['mine', 'other'])
  fireEvent.click(screen.getByRole('button', { name: /^site/ })); expect(names()).toEqual(['other'])
})
test('a filtered project that disappears does not leave an empty screen', () => {
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card({ agentType: 'mine' })] }, { name: 'site', running: [card({ id: 'c', agentType: 'other' })] }]))
  render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: /^site/ }))
  act(() => { bridge.send(board([{ name: 'shop', running: [card({ agentType: 'mine' })] }])); vi.advanceTimersByTime(250) }); expect(names()).toEqual(['mine'])
})
test('a line break in an agent name does no harm', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: [card({ agentType: 'two\nlines' })] }]))} />); expect(names()).toEqual(['two lines'])
})
test('no view shows what a name has for a terminal or for the direction of the text', async () => {
  const bad = '\x1b[31mre\u202ed\x07', call = { kind: 'did' as const, at: NOW, callId: 'c1', tool: bad, text: bad, target: `/work/${bad}`, failed: true, step: 2 }, shown = card({ agentType: bad, title: bad, activity: bad, action: bad }), b = board([{ name: bad, running: [shown], finished: [finished({ ...shown, id: 'f', status: 'finished' })] }, { name: 'site' }], { feedback: [feedback({ agentType: bad, what: `"${bad}" failed 3 times.`, todo: bad })] })
  const bridge = new FakeBridge(b); bridge.history = [past({ agentType: bad, title: bad, project: `/work/${bad}` })]; bridge.lessons = [{ agentType: bad, lessons: [{ kind: 'strength', text: 'Good' }] }]
  bridge.details.set('a1', details({ agentType: bad, title: bad, model: bad, nested: [{ id: 'n', agentType: bad, title: bad, status: 'finished' }], rounds: [roundDetails({ checklist: { steps: [bad, bad], current: 2, revised: false }, tools: [{ name: bad, count: 1, failed: 0 }], files: [`/work/${bad}`], errors: [], work: [call] })] })); render(<App bridge={bridge} />)
  /** All that can be seen, spoken or pointed at. A choice keeps the real name as its value, which nobody sees. */
  const seen = () => [...document.body.querySelectorAll('*')].flatMap((e) => [...[...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue!), ...['title', 'aria-label'].map((a) => e.getAttribute(a) ?? '')]).join('\n')
  const look = (times: number) => { const text = seen(); expect(text).not.toMatch(/\[31m|[\x00-\x09\x0b-\x1f\u202e]/); expect(text.split(/\bred\b/).length - 1).toBeGreaterThanOrEqual(times) }
  fireEvent.click(screen.getByRole('button', { name: 'Finished (1)' })); look(12)
  for (const [view, times] of [['Mascots', 8], ['Feedback, 1 item', 4], ['History', 5], ['Settings', 1]] as const) { fireEvent.click(screen.getByRole('button', { name: view })); await act(async () => {}); look(times) }
  fireEvent.click(screen.getByRole('button', { name: 'Agents' })); fireEvent.click(main().getAllByRole('button')[0]!); await act(async () => {}); expect(screen.getByRole('dialog').textContent).toContain('Tools'); look(25)
})
test('arrow keys move between cards', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: many(2) }, { name: 'site', running: [card({ id: 'z', agentType: 'last' })] }]))} />)
  const cards = main().getAllByRole('button'); cards[0]!.focus()
  fireEvent.keyDown(cards[0]!, { key: 'ArrowRight' }); expect(document.activeElement).toBe(cards[1])
  fireEvent.keyDown(cards[1]!, { key: 'ArrowRight' }); expect(document.activeElement).toBe(cards[2])
  fireEvent.keyDown(cards[2]!, { key: 'ArrowLeft' }); expect(document.activeElement).toBe(cards[1])
  fireEvent.keyDown(cards[1]!, { key: 'End' }); expect(document.activeElement).toBe(cards[2])
  fireEvent.keyDown(cards[2]!, { key: 'Home' }); expect(document.activeElement).toBe(cards[0])
})
test('says what to do when nothing runs', () => {
  render(<App bridge={new FakeBridge(board([]))} />)
  expect(screen.getByText('No subagents running. Start one in Claude Code and it appears here.')).toBeTruthy()
})
test('says so when only hidden built-in agents run', () => {
  const none = 'No subagents running. Start one in Claude Code and it appears here.', hidden = 'Only hidden built-in agents are running.', builtIn = card({ isBuiltIn: true }), bridge = new FakeBridge(board([{ name: 'shop', running: [builtIn] }, { name: 'site', finished: [finished({ id: 'b' })] }])); bridge.settings = { ...bridge.settings, hideBuiltIn: true }
  render(<App bridge={bridge} />); expect(screen.getByText(hidden)).toBeTruthy(); expect(screen.queryByText(none)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^site/ })); expect(screen.getByText(none)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: /^All projects/ })); expect(screen.getByText(hidden)).toBeTruthy()
  act(() => { bridge.send(board([{ name: 'shop', running: [builtIn, card({ id: 'c' })] }])); vi.advanceTimersByTime(250) }); expect(screen.queryByText(hidden)).toBeNull(); fireEvent.click(screen.getByRole('checkbox', { name: 'Hide built-in agents' })); expect(names()).toHaveLength(2)
})
test('time counts without new boards', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: [card()] }]))} />); expect(main().getByRole('button').textContent).toContain('9m 40s')
  act(() => { vi.advanceTimersByTime(2_000) }); expect(main().getByRole('button').textContent).toContain('9m 42s')
})
test('when the app around it is gone, it says what to do, marks the numbers as old and stops counting', () => {
  const bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card()] }])), { lost: 'Gone. Open it again.' }); render(<App bridge={bridge} />)
  act(() => bridge.connect('lost')); const time = /9m \d+s/.exec(main().getByRole('button').textContent!)![0]
  expect(screen.getByRole('alert').textContent).toBe('Gone. Open it again.'); expect(screen.queryByText(/^Reconnecting/)).toBeNull(); expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull(); expect(screen.getByRole('main').dataset.stale).toBe('true')
  act(() => { vi.advanceTimersByTime(5_000) }); expect(main().getByRole('button').textContent).toContain(time)
  act(() => bridge.connect('live')); act(() => { vi.advanceTimersByTime(2_000) }); expect(screen.queryByRole('alert')).toBeNull(); expect(main().getByRole('button').textContent).toContain('9m 47s')
})
test('open details give way to that message, and come back', () => {
  const bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card()] }])), { lost: 'Gone' }); render(<App bridge={bridge} />); fireEvent.click(main().getByRole('button')); expect(screen.getByRole('dialog')).toBeTruthy()
  act(() => bridge.connect('lost')); expect(screen.queryByRole('dialog')).toBeNull(); act(() => bridge.connect('live')); expect(screen.getByRole('dialog')).toBeTruthy()
})
test('open details stay closed when the connection returns while the user is somewhere else, and take no focus', () => {
  const bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card()] }])), { lost: 'Gone' }); render(<App bridge={bridge} />); fireEvent.click(main().getByRole('button')); act(() => bridge.connect('lost'))
  const has = vi.spyOn(document, 'hasFocus').mockReturnValue(false), show = vi.spyOn(HTMLDialogElement.prototype, 'showModal'), focus = vi.spyOn(HTMLElement.prototype, 'focus'); act(() => bridge.connect('live'))
  const calls = [show.mock.calls.length, focus.mock.calls.length]; has.mockRestore(); show.mockRestore(); focus.mockRestore(); expect(calls).toEqual([0, 0]); expect(screen.queryByRole('dialog')).toBeNull()
  act(() => bridge.connect('lost')); act(() => bridge.connect('live')); expect(screen.queryByRole('dialog')).toBeNull()
})
test('a run asked for from outside opens and gets the focus while the page has none, also when the connection was lost', () => {
  const bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card()] }])), { lost: 'Gone' }); render(<App bridge={bridge} />); const has = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  try {
    const opens = () => { expect(document.activeElement).toBe(screen.getByRole('dialog')); fireEvent.click(screen.getByRole('button', { name: 'Close' })); expect(screen.queryByRole('dialog')).toBeNull() }
    act(() => bridge.openRun('a1')); opens(); act(() => bridge.connect('lost')); act(() => bridge.openRun('a1')); act(() => bridge.connect('live')); opens()
  } finally { has.mockRestore() }
})
test('details that came back stay open when the engine starts again while the user is somewhere else', () => {
  const bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card()] }])), { lost: 'Gone' }); render(<App bridge={bridge} />); fireEvent.click(main().getByRole('button')); act(() => bridge.connect('lost')); act(() => bridge.connect('live'))
  const has = vi.spyOn(document, 'hasFocus').mockReturnValue(false); act(() => bridge.connect('restarting')); act(() => bridge.connect('live')); has.mockRestore(); expect(screen.getByRole('dialog')).toBeTruthy()
})
test('a click on a card while that message shows opens nothing later, but a run asked for from outside opens', () => {
  const bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card()] }])), { lost: 'Gone' }); render(<App bridge={bridge} />); act(() => bridge.connect('lost'))
  fireEvent.click(main().getByRole('button')); act(() => bridge.connect('live')); expect(screen.queryByRole('dialog')).toBeNull(); expect(bridge.asked).toEqual([])
  act(() => bridge.connect('lost')); act(() => bridge.openRun('a1')); expect(screen.queryByRole('dialog')).toBeNull(); act(() => bridge.connect('live')); expect(screen.getByRole('dialog')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Close' })); fireEvent.click(main().getByRole('button')); expect(screen.getByRole('dialog')).toBeTruthy()
})
test('without a board it does not claim to be reading when the app around it is gone', () => {
  const bridge = Object.assign(new FakeBridge(), { lost: 'Gone' }); render(<App bridge={bridge} />); expect(screen.getByText('Reading your logs')).toBeTruthy()
  act(() => bridge.connect('lost')); expect(screen.queryByText('Reading your logs')).toBeNull(); expect(screen.getByRole('alert').textContent).toBe('Gone')
})
test('new numbers show within half a second, whenever they arrive', () => {
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card()] }])); render(<App bridge={bridge} />)
  for (let i = 0; i < 4; i++) {
    act(() => { vi.advanceTimersByTime(250) })
    act(() => { bridge.send(board([{ name: 'shop', running: [card({ activity: `step ${i}` })] }])); vi.advanceTimersByTime(500) })
    expect(screen.getByRole('main').textContent).toContain(`step ${i}`)
  }
})
test('new agents and statuses show at the next tick', () => {
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card()] }])); render(<App bridge={bridge} />)
  for (const status of ['quiet', 'long-step', 'working', 'failed'] as const) {
    act(() => { bridge.send(board([{ name: 'shop', running: [card({ status }), card({ id: status, agentType: `new-${status}` })] }])); vi.advanceTimersByTime(250) })
    expect(names()).toEqual(['my-bug-finder', `new-${status}`]); expect(main().getAllByRole('button')[0]!.dataset.status).toBe(status)
  }
})
test('an idle window needs no timer', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', finished: [finished()] }]))} />); act(() => { vi.advanceTimersByTime(5_000) })
  expect(vi.getTimerCount()).toBe(0)
})
test('"Running" in the header is as faint as the agents below it while the connection is lost, and only then', () => {
  const builtIn = card({ id: 'b', isBuiltIn: true }), bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card(), builtIn] }])), { lost: 'Gone' }); bridge.settings = { ...bridge.settings, hideBuiltIn: true }; useTheme(); render(<App bridge={bridge} />)
  const header = within(screen.getByRole('banner')), faint = (e: Element) => { for (let at: Element | null = e; at; at = at.parentElement) { const { opacity } = getComputedStyle(at); if (opacity !== '' && opacity !== '1') return opacity } return 'no' }
  const all = () => [header.getByText('Running 1'), header.getByText(/1 hidden/), screen.getByRole('region', { name: 'shop' })].map(faint)
  expect(all()).toEqual(['no', 'no', 'no']); for (const lost of ['lost', 'restarting', 'failed'] as const) { act(() => bridge.connect(lost)); expect(all(), lost).toEqual(['0.45', '0.45', '0.45']) }
  act(() => bridge.connect('live')); expect(all()).toEqual(['no', 'no', 'no'])
})
test('shows problems and a lost connection, and marks old numbers', () => {
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card()] }], { problems: ["Can't read this log format"] })); render(<App bridge={bridge} />)
  expect(screen.getByText("Can't read this log format")).toBeTruthy()
  act(() => bridge.connect('restarting')); expect(screen.getByText(/^Reconnecting/)).toBeTruthy(); expect(screen.getByRole('main').dataset.stale).toBe('true')
  act(() => bridge.connect('failed')); fireEvent.click(screen.getByRole('button', { name: 'Try again' })); expect(bridge.retried).toBe(1)
})
test('an engine that refused to start says why, and nothing offers to try the same again', () => {
  const bridge = new FakeBridge(undefined, 'starting'); render(<App bridge={bridge} />); act(() => bridge.connect('failed', 'It is the wrong folder.'))
  expect(screen.getByRole('alert').textContent).toBe('It is the wrong folder.'); expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull(); expect(screen.queryByText('Reading your logs')).toBeNull()
  act(() => bridge.connect('failed')); expect(screen.getByRole('alert').textContent).toContain('The dashboard stopped reading your logs'); expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
})
test('the icon bar switches views, and its open view folds the side panel', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: many(2) }]))} />); const bar = within(screen.getByRole('navigation', { name: 'Views' })), agents = bar.getByRole('button', { name: 'Agents' })
  expect(agents.getAttribute('aria-current')).toBe('page'); expect(screen.getByRole('complementary')).toBeTruthy()
  fireEvent.click(agents); expect(screen.queryByRole('complementary')).toBeNull(); fireEvent.click(agents); expect(screen.getByRole('complementary')).toBeTruthy()
  fireEvent.click(bar.getByRole('button', { name: 'Mascots' })); expect(bar.getByRole('button', { name: 'Mascots' }).getAttribute('aria-current')).toBe('page'); expect(document.querySelector('.card')).toBeNull()
})
test('the side panel lists projects with their running agents', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: many(2) }, { name: 'site', running: [card({ id: 'z' })] }]))} />); const panel = within(screen.getByRole('complementary'))
  expect(panel.getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['All projects3', 'true'], ['shop2', 'false'], ['site1', 'false']])
})
test('the mascots say so when only hidden built-in agents work', () => {
  const none = 'No agent is working right now.', hidden = 'Only hidden built-in agents are working right now.', builtIn = card({ isBuiltIn: true }), bridge = new FakeBridge(board([{ name: 'shop', running: [builtIn, card({ id: 'q', status: 'quiet' })] }, { name: 'site', running: [card({ id: 'r', status: 'quiet' })] }])); bridge.settings = { ...bridge.settings, hideBuiltIn: true }
  render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'Mascots' })); expect(screen.getByText(hidden)).toBeTruthy(); expect(screen.queryByText(none)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^site/ })); expect(screen.getByText(none)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: /^shop/ })); expect(screen.getByText(hidden)).toBeTruthy()
  const send = (...running: Parameters<typeof card>[0][]) => act(() => { bridge.send(board([{ name: 'shop', running: running.map(card) }])); vi.advanceTimersByTime(250) }); send({ isBuiltIn: true, status: 'quiet' }); expect(screen.getByText(none)).toBeTruthy(); send({ isBuiltIn: true }, { id: 'c' }); expect(screen.queryByText(hidden)).toBeNull(); expect(names()).toHaveLength(1)
})
test('mascots are shown only for agents that work', async () => {
  const running = [card({ id: '1', agentType: 'busy', activity: 'Run the tests' }), card({ id: '2', agentType: 'slow', status: 'long-step', openCall: { name: 'Bash', startedAt: NOW - 600_000 } }), card({ id: '3', agentType: 'dozing', status: 'quiet' })]
  const bridge = new FakeBridge(board([{ name: 'shop', running, finished: [finished({ id: '4', agentType: 'done' })] }])); render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'Mascots' }))
  expect(names()).toEqual(['busy', 'slow']); expect(screen.getByRole('main').textContent).toContain('Run the tests')
  fireEvent.click(main().getByRole('button', { name: /^busy/ })); await act(async () => {}); expect(screen.getByRole('dialog')).toBeTruthy()
  act(() => { bridge.send(board([{ name: 'shop', running: [running[2]!] }])); vi.advanceTimersByTime(250) }); expect(screen.getByText('No agent is working right now.')).toBeTruthy()
})
test('an agent that starts while Settings is open is shown, although nothing was running', async () => {
  const bridge = new FakeBridge(board([{ name: 'shop', finished: [finished()] }])); render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'Settings' })); await act(async () => { await vi.advanceTimersByTimeAsync(500) })
  act(() => { bridge.send(board([{ name: 'shop', running: [card({ id: 'new', agentType: 'new-agent' })], finished: [finished()] }])); vi.advanceTimersByTime(1_000) }); expect(screen.getByRole('banner').textContent).toContain('Running 1')
  fireEvent.click(screen.getByRole('button', { name: 'Agents' })); expect(names()).toContain('new-agent')
})

test('an agent that has just finished stays in its place for a moment, without being counted', () => {
  const at = (...running: Parameters<typeof card>[0][]) => board([{ name: 'shop', running: running.map(card) }]), bridge = new FakeBridge(at({ id: 'a', agentType: 'first', progress: 25 }, { id: 'b', agentType: 'second', isBuiltIn: true }))
  const send = (b: ReturnType<typeof board>) => act(() => { bridge.send(b); vi.advanceTimersByTime(250) }), first = () => main().getByRole('button', { name: /^first/ })
  render(<App bridge={bridge} />); const button = first(); button.focus()
  const done = { id: 'a', agentType: 'first', progress: 100, status: 'finished', over: true, endedAt: NOW, activity: '100% complete' } as const; send(at(done, { id: 'b', agentType: 'second', isBuiltIn: true }))
  // The same button, so that the gauge can fill up and the keyboard stays where it is.
  expect(first()).toBe(button); expect(document.activeElement).toBe(button); expect(button.textContent).toContain('100% complete'); expect(button.querySelectorAll('[data-lit=true]')).toHaveLength(25); expect(main().queryByRole('button', { name: /good|poor/i })).toBeNull()
  expect(names()).toEqual(['first', 'second']); expect(screen.getByRole('banner').textContent).toContain('Running 1'); expect(within(screen.getByRole('group', { name: 'Projects' })).getAllByRole('button').map((r) => r.textContent)).toEqual(['All projects1', 'shop1'])
  fireEvent.click(screen.getByRole('button', { name: 'Mascots' })); expect(names()).toEqual(['first', 'second']); expect(screen.getByRole('main').textContent).toContain('100% complete'); fireEvent.click(screen.getByRole('button', { name: 'Agents' }))
  send(at(done)); expect(screen.getByRole('banner').textContent).toContain('Running 0'); expect(names()).toEqual(['first']); expect(main().queryByText(/No subagents running/)).toBeNull()
  send(board([{ name: 'shop', finished: [finished({ id: 'a', agentType: 'first' })] }])); expect(names()).toEqual([]); expect(main().getByRole('button', { name: 'Finished (1)' })).toBeTruthy()
})

const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const remembering = (now: ReturnType<Memory['read']>) => { const written: Parameters<Memory['write']>[0][] = []; return { written, read: () => now, write: (v: Parameters<Memory['write']>[0]) => { written.push(v) } } }
const view = () => within(screen.getByRole('navigation', { name: 'Views', hidden: true })).getAllByRole('button', { hidden: true }).find((b) => b.getAttribute('aria-current') === 'page')!.title
const withRun = () => { const bridge = new FakeBridge(board([{ name: 'shop', running: [card()] }])); bridge.details.set('a1', details()); return bridge }
test('starts where the memory says, and remembers each change of view or run', async () => {
  const memory = remembering({ view: 'feedback', opened: 'a1' }); render(<App bridge={withRun()} memory={memory} />); await settle()
  expect(view()).toBe('Feedback'); const dialog = within(screen.getByRole('dialog')); expect(dialog.getByRole('heading', { name: 'my-bug-finder' })).toBeTruthy()
  fireEvent.click(dialog.getByRole('button', { name: 'Close' })); expect(memory.written.at(-1)).toEqual({ view: 'feedback' })
  fireEvent.click(screen.getByRole('button', { name: 'Agents' })); expect(memory.written.at(-1)).toEqual({ view: 'agents' })
  fireEvent.click(main().getByRole('button', { name: /^my-bug-finder/ })); await settle(); expect(memory.written.at(-1)).toEqual({ view: 'agents', opened: 'a1' })
  const writes = memory.written.length; await settle(3_000); expect(memory.written).toHaveLength(writes)
})
test.each([[{}], [{ view: 'nonsense' as never }], [{ view: 'toString' as never, opened: 7 as never }]])('a memory of %j starts at Agents without a run', (now) => {
  render(<App bridge={withRun()} memory={remembering(now)} />); expect(view()).toBe('Agents'); expect(screen.queryByRole('dialog')).toBeNull()
})
test('a remembered run that no longer exists says so, and can be closed', async () => {
  const memory = remembering({ opened: 'gone' }); render(<App bridge={withRun()} memory={memory} />); await settle(); const dialog = within(screen.getByRole('dialog')); expect(dialog.getByText('This run can no longer be found.')).toBeTruthy()
  fireEvent.click(dialog.getByRole('button', { name: 'Close' })); expect(screen.queryByRole('dialog')).toBeNull(); expect(memory.written.at(-1)).toEqual({ view: 'agents' })
})
test('a remembered run is read again when the engine is ready', async () => {
  const bridge = new FakeBridge(undefined, 'starting'); render(<App bridge={bridge} memory={remembering({ opened: 'p1' })} />); await settle(); expect(screen.getByRole('dialog').textContent).toContain('Reading the log')
  bridge.details.set('p1', details({ id: 'p1', status: 'finished' })); act(() => { bridge.connect('live'); bridge.send(board([])) }); await settle(); expect(within(screen.getByRole('dialog')).getByRole('heading', { name: 'my-bug-finder' })).toBeTruthy()
})
test.each([['null', async () => null], ['a failure', async () => { throw new Error('no') }]])('a remembered run is not called missing because of %s from before the engine was ready', async (_, early) => {
  const bridge = new FakeBridge(undefined, 'starting'); bridge.getDetails = early; render(<App bridge={bridge} memory={remembering({ opened: 'p1' })} />); await settle(); const says = () => screen.getByRole('dialog').textContent; expect(says()).toBe('Reading the log')
  let answer: (run: ReturnType<typeof details> | null) => void = () => {}; bridge.getDetails = () => new Promise((resolve) => { answer = resolve }); act(() => { bridge.connect('live'); bridge.send(board([])) }); await settle(1_000); expect(says()).toBe('Reading the log')
  answer(null); await settle(); expect(says()).toBe('This run can no longer be found.')
})
test('another part of the app can open a run, in any view and over another run', async () => {
  const bridge = withRun(); bridge.details.set('b1', details({ id: 'b1', agentType: 'helper' })); const { unmount } = render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  for (const [id, name] of [['a1', 'my-bug-finder'], ['b1', 'helper']] as const) { act(() => bridge.openRun(id)); await settle(); expect(within(screen.getByRole('dialog')).getByRole('heading', { name })).toBeTruthy() }
  unmount(); bridge.openRun('a1'); expect(screen.queryByRole('dialog')).toBeNull()
})
test('works without a way to be asked for a run', () => { const bridge = withRun(); bridge.onOpenRun = undefined; render(<App bridge={bridge} />); expect(names()).toEqual(['my-bug-finder']) })
const draggable = (e: Element) => [...theme.matchAll(/([^{}]+)\{[^}]*app-region: drag/g)].some(([, selector]) => e.matches(selector!.trim()))
test.each([['darwin', true, '92px'], ['linux', true, '20px'], ['win32', true, '20px'], ['vscode', false, '20px']])('on %s the header moves the window: %s, and starts at %s', (platform, drags, left) => {
  useTheme(); render(<App bridge={Object.assign(withRun(), { platform })} />); const header = screen.getByRole('banner'); expect(draggable(header)).toBe(drags); expect(getComputedStyle(header).paddingLeft).toBe(left)
})

const SECRET = 'rm -rf /secret', BROKEN = 'Something went wrong on this screen.'
const quietly = () => vi.spyOn(console, 'error').mockImplementation(() => {})
test('a screen that breaks says so without the reason, and can be shown again', () => {
  const log = quietly(); let broken = true, made = 0
  const Screen = () => { useState(() => { made++ }); if (broken) throw new Error(SECRET); return <p>Fine</p> }
  render(<ErrorScreen><Screen /></ErrorScreen>); expect(screen.getByRole('alert').textContent).toContain(BROKEN); expect(document.body.textContent).not.toContain('secret'); const again = screen.getByRole('button', { name: 'Show it again' }); expect(document.activeElement).toBe(again)
  fireEvent.click(again); expect(screen.getByText(BROKEN)).toBeTruthy(); broken = false; const before = made; fireEvent.click(screen.getByRole('button', { name: 'Show it again' })); expect(screen.getByText('Fine')).toBeTruthy(); expect(screen.queryByText(BROKEN)).toBeNull(); expect(made).toBeGreaterThan(before); log.mockRestore()
})
test('one broken view leaves the others usable', () => {
  const log = quietly(); render(<App bridge={new FakeBridge(board([{ name: 'shop', running: [card()] }], { feedback: [feedback({ evidence: undefined as never })] }))} />)
  fireEvent.click(screen.getByRole('button', { name: /^Feedback/ })); expect(main().getByText(BROKEN)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Agents' })); expect(names()).toEqual(['my-bug-finder']); expect(screen.queryByText(BROKEN)).toBeNull(); log.mockRestore()
})
test('a run that breaks its details can be closed, also when it was remembered', async () => {
  const log = quietly(); const bridge = withRun(); bridge.details.set('a1', details({ rounds: [] })); bridge.details.set('b1', details({ id: 'b1', agentType: 'helper' })); render(<App bridge={bridge} memory={remembering({ opened: 'a1' })} />); await settle()
  const dialog = within(screen.getByRole('dialog')); expect(dialog.getByText(BROKEN)).toBeTruthy(); act(() => bridge.openRun('b1')); await settle(); expect(dialog.getByRole('heading', { name: 'helper' })).toBeTruthy()
  act(() => bridge.openRun('a1')); await settle(); fireEvent.click(dialog.getByRole('button', { name: 'Close' })); expect(screen.queryByRole('dialog')).toBeNull(); expect(names()).toEqual(['my-bug-finder']); log.mockRestore()
})
