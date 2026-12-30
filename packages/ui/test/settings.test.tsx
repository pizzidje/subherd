// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '@subherd/engine/browser'
import { App } from '../src/App.js'
import { CommandLine } from '../src/CommandLine.js'
import { About, parseLimit } from '../src/Settings.js'
import { board, card, FakeBridge, NOW, past } from './made-up.js'

beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)
const enter = async (name: string, value: string) => { fireEvent.change(field(name), { target: { value } }); fireEvent.blur(field(name)); await act(async () => {}) }
async function open(over: Partial<FakeBridge> = {}, b = board([{ name: 'shop', running: [card()] }])) {
  const bridge = Object.assign(new FakeBridge(b), { history: [past({ agentType: 'writer' })] }, over); render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'Settings' })); await act(async () => {}); return bridge
}

test.each([['200k', 200_000], ['200,000', 200_000], [' 1.5M ', 1_500_000], ['500', 500], ['200.000', 200_000], ['1,5m', 1_500_000], ['1 500 000', 1_500_000], ['', null], ['12.5', undefined], ['many', undefined], ['-5', undefined], ['0', undefined], ['1e9', undefined], ['0.0001k', undefined]])('reads the limit %j as %s', (text, limit) => expect(parseLimit(text)).toBe(limit))
test('sets and clears the limit for every agent', async () => {
  const bridge = await open(); await enter('Token limit for one run', '200k'); expect(bridge.settings.tokenLimit).toBe(200_000); expect(field('Token limit for one run').value).toBe('200,000')
  await enter('Token limit for one run', ''); expect(bridge.settings.tokenLimit).toBeNull()
})
test('a wrong limit is explained and not saved', async () => {
  const bridge = await open(); await enter('Token limit for one run', 'lots'); expect(bridge.patches).toEqual([]); expect(field('Token limit for one run').getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByText('Use a number such as 200k or 1.5M, or leave it empty.')).toBeTruthy()
})
test('one agent can have its own limit, whether it runs now or ran before', async () => {
  const bridge = await open(); expect([...field('Agent').querySelectorAll('option')].map((o) => o.textContent)).toEqual(['my-bug-finder', 'writer'])
  fireEvent.change(field('Agent'), { target: { value: 'writer' } }); await enter('Token limit for writer', '50k'); expect(bridge.settings.agentTokenLimits).toEqual({ writer: 50_000 })
  fireEvent.change(field('Agent'), { target: { value: 'my-bug-finder' } }); expect(field('Token limit for my-bug-finder').value).toBe('')
  fireEvent.change(field('Agent'), { target: { value: 'writer' } }); await enter('Token limit for writer', ''); expect(bridge.settings.agentTokenLimits).toEqual({})
})
test('a mascot can be changed and put back', async () => {
  const bridge = await open(); fireEvent.change(field('Animal'), { target: { value: 'owl' } }); await act(async () => {}); fireEvent.change(field('Colour'), { target: { value: 'green' } }); await act(async () => {})
  expect(bridge.settings.mascots).toEqual({ 'my-bug-finder': { body: 'owl', colour: 'green' } }); expect(field('Animal').value).toBe('owl')
  fireEvent.click(screen.getByRole('button', { name: 'Use the original' })); await act(async () => {}); expect(bridge.settings.mascots).toEqual({}); expect(field('Animal').value).toBe('elephant')
})
test('hiding built-in agents is remembered, and is the same switch as in the side panel', async () => {
  const bridge = await open(); fireEvent.click(field('Hide built-in agents')); await act(async () => {}); expect(bridge.settings.hideBuiltIn).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Agents' })); expect(field('Hide built-in agents').checked).toBe(true)
})
test('help for agents can be switched off, with what it is and what it costs, and the focus stays on the switch', async () => {
  const bridge = await open(), section = within(screen.getByRole('region', { name: 'Help for agents' })), box = section.getByRole<HTMLInputElement>('checkbox', { name: 'Help agents while they work' }); expect(box.checked).toBe(true)
  const text = section.getByText('An agent whose call keeps failing gets a short note, and says at the end what would have prevented it. This uses a few of your own tokens in every run, and some more when there is trouble. It needs the plugin, and Node 22.12 or later.'); expect(box.getAttribute('aria-describedby')).toBe(text.id)
  expect(section.getByText('The plugin is the same add-on that gives agents their checklist. Only this help, the checklist and the command /subherd:open, when you type it, use tokens.')).toBeTruthy()
  box.focus(); for (const on of [false, true]) { fireEvent.click(box); await act(async () => {}); expect(bridge.patches.at(-1)).toEqual({ agentNotes: on }); expect(box.checked).toBe(on); expect(document.activeElement).toBe(box) }
})
test('until the settings have come, the switch for the help cannot be used, also when the engine does not start', async () => {
  let come = (_: Settings) => {}; const bridge = await open({ onSettings: (l) => { come = l; return () => {} }, onConnection: (l) => { l('failed'); return () => {} } }), box = field('Help agents while they work')
  expect(box.disabled).toBe(true); fireEvent.click(box); expect(bridge.patches).toEqual([])
  await act(async () => { come({ ...DEFAULT_SETTINGS, agentNotes: false }) }); expect(field('Help agents while they work')).toBe(box); expect(box.disabled).toBe(false); expect(box.checked).toBe(false)
})
test('says when a change could not be saved', async () => { await open({ refuse: true }); fireEvent.click(field('Hide built-in agents')); await act(async () => {}); expect(screen.getByText('Could not save that change. Try again.')).toBeTruthy() })
test('says what this app is', async () => { await open(); expect(screen.getByRole('main').textContent).toMatch(/Unofficial.*works with Claude Code.*This app only reads Claude Code's files on this computer, keeps its own data in a folder of its own, and sends nothing anywhere\. Only the plugin talks to agents\./) })

test('the add-on is offered until a checklist is seen or the offer is closed', async () => {
  const bridge = new FakeBridge(board([], { offersAddon: true })); render(<App bridge={bridge} />); const offer = within(screen.getByRole('region', { name: 'Show real percentages' }))
  const text = screen.getByRole('main').textContent!; for (const part of ['in every project', 'about 250 more each time a subagent calls Claude', 'With 50 calls that makes about 12,500 to 17,500 tokens. This is calculated, not measured.', bridge.addonCommand]) expect(text).toContain(part)
  fireEvent.click(offer.getByRole('button', { name: 'Close' })); await act(async () => {}); expect(bridge.settings.addonOfferClosed).toBe(true); expect(screen.queryByText(bridge.addonCommand)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Settings' })); await act(async () => {}); expect(screen.getByText(bridge.addonCommand)).toBeTruthy()
})
test('an add-on that could not be prepared is not offered with a command, until it can be', async () => {
  const bridge = new FakeBridge(board([], { offersAddon: true })), why = 'The add-on could not be prepared. The disk is full.'; render(<App bridge={bridge} />); expect(screen.getByText(bridge.addonCommand)).toBeTruthy()
  for (const view of ['Agents', 'Settings']) {
    fireEvent.click(screen.getByRole('button', { name: view })); act(() => bridge.addonFails(why)); const offer = screen.getByRole('region', { name: 'Show real percentages' }); expect(within(offer).getByRole('status').textContent).toBe(why)
    expect(screen.queryByText(bridge.addonCommand)).toBeNull(); expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull(); expect(offer.textContent).not.toContain('run this in a terminal')
    act(() => bridge.addonFails(undefined)); expect(screen.getByText(bridge.addonCommand)).toBeTruthy(); expect(screen.queryByText(why)).toBeNull()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Agents' })); act(() => bridge.addonFails(why)); fireEvent.click(screen.getByRole('button', { name: 'Close' })); await act(async () => {}); expect(bridge.settings.addonOfferClosed).toBe(true); expect(screen.queryByText(why)).toBeNull()
})
test('the offer comes after the cards, so it never pushes agents out of view', () => {
  render(<App bridge={new FakeBridge(board([{ name: 'shop', running: [card()] }], { offersAddon: true }))} />)
  expect(document.querySelector('.card')!.compareDocumentPosition(screen.getByRole('region', { name: 'Show real percentages' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
test('no offer once a checklist was seen', () => { const bridge = new FakeBridge(board([])); render(<App bridge={bridge} />); expect(screen.queryByText(bridge.addonCommand)).toBeNull() })
test('a command of two lines is shown and copied as two', async () => {
  const writeText = vi.fn(async (_text: string) => {}); vi.stubGlobal('navigator', { clipboard: { writeText } }); render(<CommandLine command={'first\nsecond'} />)
  expect(document.querySelector('.command code')!.textContent).toBe('first\nsecond'); fireEvent.click(screen.getByRole('button', { name: 'Copy' })); await act(async () => {}); expect(writeText).toHaveBeenCalledWith('first\nsecond')
})
test('Copy copies the command, and says so or what to do instead', async () => {
  const writeText = vi.fn(async (_: string) => {}); vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } }); const bridge = new FakeBridge(board([], { offersAddon: true })); render(<App bridge={bridge} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy' })); await act(async () => {}); expect(writeText).toHaveBeenCalledWith(bridge.addonCommand); expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy()
  writeText.mockRejectedValueOnce(new Error('no')); fireEvent.click(screen.getByRole('button', { name: 'Copied' })); await act(async () => {}); expect(screen.getByText('Select the command to copy it.')).toBeTruthy()
})
test('the settings say how to remove the add-on, also once checklists were seen, with a button to copy it', async () => {
  const writeText = vi.fn(async (_: string) => {}); vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } }); const bridge = await open(), section = within(screen.getByRole('region', { name: 'Remove the checklist add-on' }))
  expect(section.getByText(bridge.removeCommand)).toBeTruthy(); fireEvent.click(section.getByRole('button', { name: 'Copy the command for removing' })); await act(async () => {}); expect(writeText).toHaveBeenCalledWith(bridge.removeCommand); expect(section.getByRole('button').textContent).toBe('Copied')
})
test.each(['a terminal', 'PowerShell'])('the screens say to run both commands in %s where that is the place', async (typeIn) => {
  await open({ typeIn }, board([], { offersAddon: true })); const said = (name: string) => screen.getByRole('region', { name }).textContent
  expect(said('Show real percentages')).toContain(`To add it, run this in ${typeIn}:`); expect(said('Remove the checklist add-on')).toContain(`To remove it, run this in ${typeIn}, before`); expect(said('Remove the checklist add-on')).toContain('for one project only'); expect(said('Remove the checklist add-on')).toContain('--scope project'); expect(said('Remove the checklist add-on')).toContain('Your organisation')
})
test('About names the releases page of the project by itself, as text and not as a link', () => {
  const { container } = render(<About version="1.2.3" />)
  expect(container.querySelector('code')!.textContent).toBe('https://github.com/pizzidje/subherd/releases')
  // Nothing that a click or the page itself would open.
  expect(container.querySelector('a, iframe, img, form, link, script')).toBeNull()
})

test('About shows the version, and where new ones appear as text to copy, once that is known', async () => {
  await open(); expect(within(screen.getByRole('region', { name: 'About' })).getByText('Subherd 1.2.3')).toBeTruthy(); cleanup()
  const { container, rerender } = render(<About version="1.2.3" releases="" />); expect(screen.queryByRole('button')).toBeNull(); expect(container.querySelector('code')).toBeNull()
  rerender(<About version="1.2.3" releases="https://example.com/releases" />); expect(container.querySelector('code')!.textContent).toBe('https://example.com/releases'); expect(container.querySelector('a')).toBeNull(); expect(screen.getByText('New versions appear here:')).toBeTruthy()
  const writeText = vi.fn(async (_: string) => {}); vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } }); fireEvent.click(screen.getByRole('button', { name: 'Copy the address' })); await act(async () => {}); expect(writeText).toHaveBeenCalledWith('https://example.com/releases')
  writeText.mockRejectedValueOnce(new Error('no')); fireEvent.click(screen.getByRole('button')); await act(async () => {}); expect(screen.getByText('Select the address to copy it.')).toBeTruthy()
})
test('chosen looks show on cards and in details', async () => {
  const bridge = new FakeBridge(board([{ name: 'shop', running: [card()] }])); bridge.settings = { ...DEFAULT_SETTINGS, mascots: { 'my-bug-finder': { body: 'owl', colour: 'nonsense' } } }
  render(<App bridge={bridge} />); fireEvent.click(screen.getByRole('button', { name: 'Settings' })); await act(async () => {}); expect([field('Animal').value, field('Colour').value]).toEqual(['owl', 'green'])
})
