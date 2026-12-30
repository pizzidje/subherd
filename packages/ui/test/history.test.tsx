// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../src/App.js'
import { board, card, details, FakeBridge, finished, NOW, past } from './made-up.js'

beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(() => { cleanup(); vi.useRealTimers() })
const DAY = 86_400_000
const main = () => within(screen.getByRole('main')), rows = () => main().queryAllByRole('listitem').map((r) => r.textContent!)
async function open(runs = [past()], b = board([])) {
  const bridge = new FakeBridge(b); bridge.history = runs; render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'History' })); await act(async () => {}); return bridge
}
const type = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })

test('lists past runs with what they used', async () => {
  await open([past(), past({ id: 'p2', agentType: 'writer', title: 'Write the notes', status: 'failed', project: '/work/site' })])
  expect(rows()).toHaveLength(2); for (const text of ['my-bug-finder', 'Check the checkout', 'shop', 'Finished', '90k', '3m 20s']) expect(rows()[0]).toContain(text)
  expect(rows()[1]).toContain('Failed'); expect(screen.getByText('2 runs')).toBeTruthy()
})
test('finds runs by agent or title, in any order of words', async () => {
  await open([past(), past({ id: 'p2', agentType: 'writer', title: 'Write the NOTES' })])
  type('Search agents and titles', 'notes writ'); expect(rows()).toHaveLength(1); expect(rows()[0]).toContain('writer')
  type('Search agents and titles', '.*'); expect(rows()).toHaveLength(0); expect(screen.getByText('No run matches. Try fewer words or a wider date range.')).toBeTruthy()
})
test('the projects beside it go by name, then by path, whichever ran last', async () => {
  await open(['/work/site', '/work/shop', '/other/shop', '/work/app'].map((project, i) => past({ id: `p${i}`, project, endedAt: NOW - i })))
  expect(within(screen.getByRole('complementary')).getAllByRole('button').slice(1).map((b) => b.title)).toEqual(['/work/app', '/other/shop', '/work/shop', '/work/site'])
})
test('filters by status, project and whole days', async () => {
  await open([past(), past({ id: 'p2', status: 'failed', endedAt: NOW - DAY, startedAt: NOW - DAY - 5 }), past({ id: 'p3', project: '/work/site', endedAt: NOW - 3 * DAY, startedAt: NOW - 3 * DAY - 5 })])
  type('Status', 'failed'); expect(rows()).toHaveLength(1); type('Status', '')
  type('From', '2026-12-26'); expect(rows()).toHaveLength(2); type('To', '2026-12-26'); expect(rows()).toHaveLength(1); type('From', ''); expect(rows()).toHaveLength(2); type('To', '')
  const panel = within(screen.getByRole('complementary')); expect(panel.getAllByRole('button').map((b) => b.textContent)).toEqual(['All projects3', 'shop2', 'site1'])
  fireEvent.click(panel.getByRole('button', { name: /^site/ })); expect(rows()).toHaveLength(1)
})
// Looking for a role works out the role of every row, which takes seconds here on a slow computer.
test('shows 200 at a time', async () => {
  await open(Array.from({ length: 450 }, (_, i) => past({ id: `p${i}` }))); expect(rows()).toHaveLength(200); expect(screen.getByText('450 runs')).toBeTruthy()
  const more = () => screen.queryByText('Show more', { selector: 'button' })
  fireEvent.click(more()!); expect(rows()).toHaveLength(400); fireEvent.click(more()!); expect(rows()).toHaveLength(450); expect(more()).toBeNull()
  type('Search agents and titles', 'bug'); expect(rows()).toHaveLength(200)
})
test('a run opens its details, also from the keyboard', async () => {
  const bridge = await open([past(), past({ id: 'p2' })]); bridge.details.set('p2', details({ id: 'p2', status: 'finished' }))
  const [first, second] = main().getAllByRole('listitem').map((r) => within(r).getByRole('button')); first!.focus(); fireEvent.keyDown(first!, { key: 'ArrowDown' }); fireEvent.keyDown(first!, { key: 'End' })
  expect(document.activeElement).toBe(second); fireEvent.click(second!); await act(async () => {}); expect(bridge.asked).toEqual(['p2']); expect(screen.getByRole('dialog')).toBeTruthy()
})
test('a run that ends joins the list', async () => {
  const bridge = await open([], board([{ name: 'shop', running: [card()] }])); expect(screen.getByText('No runs yet. Every subagent you run is kept here.')).toBeTruthy()
  bridge.history = [past()]; act(() => { bridge.send(board([{ name: 'shop', finished: [finished()] }])); vi.advanceTimersByTime(500) }); await act(async () => {}); expect(rows()).toHaveLength(1)
})
test('says when history cannot be read', async () => {
  const bridge = new FakeBridge(board([])); bridge.getHistory = async () => { throw new Error('no') }
  render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'History' })); await act(async () => {}); expect(screen.getByText('Could not read your history.')).toBeTruthy()
})
test.each(['lost', 'restarting'] as const)('reads it again when the connection returns after it was %s', async (gone) => {
  const bridge = new FakeBridge(board([])); let reads = 0; bridge.getHistory = async () => { reads++; throw new Error('no') }
  render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'History' })); await act(async () => {}); expect(screen.getByText('Could not read your history.')).toBeTruthy()
  await act(async () => bridge.connect(gone)); expect(screen.getByText('Could not read your history.')).toBeTruthy()
  reads = 0; bridge.getHistory = async () => { reads++; return [past()] }; await act(async () => bridge.connect('live')); expect(screen.queryByText('Could not read your history.')).toBeNull(); expect(rows()).toHaveLength(1); expect(reads).toBe(1)
})
test('is read again when a run leaves the board without having been a finished card on it', async () => {
  const other = card({ id: 'b2', agentType: 'other' }), bridge = await open([past()], board([{ name: 'shop', running: [card(), other] }])); bridge.history = [past({ id: 'a1', status: 'failed' }), past()]
  await act(async () => { bridge.send(board([{ name: 'shop', running: [other] }])); await vi.advanceTimersByTimeAsync(1_000) }); expect(rows()).toHaveLength(2)
})
