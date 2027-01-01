// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '@subherd/engine/browser'
import { App } from '../src/App.js'
import { cardText } from '../src/card-text.js'
import { board, card, details, FakeBridge, finished, NOW } from './made-up.js'

beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(() => { cleanup(); vi.useRealTimers() })
const STOP = 'Stop an agent that passes its limit'
function open(settings: Partial<Settings> = {}, over: Partial<FakeBridge> = {}) {
  const bridge = Object.assign(new FakeBridge(board([{ name: 'shop', running: [card()] }])), { settings: { ...DEFAULT_SETTINGS, ...settings } }, over); render(<App bridge={bridge} />); return bridge
}
const question = () => screen.queryByRole('region', { name: 'Token limit' })
const press = async (name: string) => { fireEvent.click(within(question()!).getByRole('button', { name })); await act(async () => {}) }

test('asks for the limit once, above the agents, without taking the keyboard', async () => {
  const bridge = open(); expect(question()).toBeTruthy(); expect(document.activeElement).toBe(document.body); expect(question()!.compareDocumentPosition(screen.getByText('my-bug-finder')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await press('5M'); expect(screen.getByRole('button', { name: '5M' }).getAttribute('aria-pressed')).toBe('true'); expect(bridge.patches).toEqual([])
  await press('Save'); expect(bridge.patches).toEqual([{ tokenLimit: 5_000_000, stopAtLimit: false, limitAsked: true }]); expect(question()).toBeNull()
})
test('takes a number of their own, and the stop with it', async () => {
  const bridge = open(), box = screen.getByLabelText<HTMLInputElement>('Another number'); fireEvent.change(box, { target: { value: '750k' } }); fireEvent.click(screen.getByLabelText(STOP)); fireEvent.keyDown(box, { key: 'Enter' }); await act(async () => {})
  expect(bridge.patches).toEqual([{ tokenLimit: 750_000, stopAtLimit: true, limitAsked: true }])
})
test('no limit is an answer too', async () => { const bridge = open(); await press('No limit'); expect(bridge.patches).toEqual([{ limitAsked: true }]); expect(bridge.settings.tokenLimit).toBeNull(); expect(question()).toBeNull() })
test.each(['', 'lots'])('saving %j explains what to do instead', async (value) => {
  const bridge = open(); if (value) fireEvent.change(screen.getByLabelText('Another number'), { target: { value } }); await press('Save')
  expect(bridge.patches).toEqual([]); expect(screen.getByRole('alert').textContent).toBe('Choose one, or type a number such as 200k or 1.5M.'); expect(screen.getByLabelText('Another number').getAttribute('aria-invalid')).toBe('true'); await press('2M'); expect(screen.queryByText(/^Choose one/)).toBeNull()
})
test('the stop that was chosen in the settings stays chosen', async () => {
  const bridge = open({ stopAtLimit: true }); expect(screen.getByLabelText<HTMLInputElement>(STOP).checked).toBe(true); await press('2M'); await press('Save'); expect(bridge.settings).toMatchObject({ tokenLimit: 2_000_000, stopAtLimit: true })
})
test('a number typed by hand stays readable, also when it is one of the choices, and the focus goes on to the agents', async () => {
  const bridge = open(), box = screen.getByLabelText<HTMLInputElement>('Another number'); await press('10M'); fireEvent.change(box, { target: { value: '5M' } }); expect(box.value).toBe('5M'); expect(screen.getByRole('button', { name: '10M' }).getAttribute('aria-pressed')).toBe('false')
  box.focus(); fireEvent.keyDown(box, { key: 'Enter' }); await act(async () => {}); expect(bridge.settings.tokenLimit).toBe(5_000_000); expect(document.activeElement?.getAttribute('data-run')).toBe('a1')
})
test('whoever has a limit or has answered is not asked, nor anybody before their settings are there', () => {
  for (const s of [{ tokenLimit: 5 }, { limitAsked: true }, { agentTokenLimits: { qa: 5 } }]) { open(s); expect(question()).toBeNull(); cleanup() }
  open({}, { onSettings: () => () => {} }); expect(question()).toBeNull()
})
test('the switches in the settings', async () => {
  const bridge = open({ limitAsked: true }, { notifies: true } as Partial<FakeBridge>); fireEvent.click(screen.getByRole('button', { name: 'Settings' })); await act(async () => {}); const stop = screen.getByLabelText<HTMLInputElement>(STOP), notify = screen.getByLabelText<HTMLInputElement>(/^Show a notification/)
  expect([stop.checked, notify.checked]).toEqual([false, true]); fireEvent.click(stop); fireEvent.click(notify); await act(async () => {}); expect(bridge.patches).toEqual([{ stopAtLimit: true }, { notify: false }]); expect([stop.checked, notify.checked]).toEqual([true, false])
})
test('a home without notifications has no switch for them', async () => { open({ limitAsked: true }); fireEvent.click(screen.getByRole('button', { name: 'Settings' })); await act(async () => {}); expect(screen.queryByLabelText(/^Show a notification/)).toBeNull() })
test('every button of the bar says what it is', () => { open(); expect([...screen.getByRole('navigation', { name: 'Views' }).querySelectorAll('.word')].map((w) => w.textContent)).toEqual(['Agents', 'Mascots', 'Feedback', 'History', 'Settings']) })
test('the app can open the settings from outside, over open details', async () => {
  const bridge = open({ limitAsked: true }); bridge.details.set('a1', details()); fireEvent.click(screen.getByText('my-bug-finder')); await act(async () => {}); expect(screen.getByRole('dialog')).toBeTruthy()
  act(() => bridge.openSettings()); expect(screen.queryByRole('dialog')).toBeNull(); expect(screen.getByLabelText('Token limit for one run')).toBeTruthy()
})
test('a card says that its agent was stopped there', () => {
  expect(cardText(finished({ status: 'stopped', overLimit: 200_000, stoppedAtLimit: true }), NOW).notes[0]).toEqual({ text: 'Stopped at your limit', warning: true })
})
