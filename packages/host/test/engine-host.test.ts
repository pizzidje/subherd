import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Board, Settings } from '../../engine/src/browser.js'
import { EngineHost, type Child } from '../src/engine-host.js'
import type { FromEngine, Shown, ToEngine } from '../src/protocol.js'

class FakeChild implements Child {
  readonly sent: ToEngine[] = []
  killed = false
  say: (m: FromEngine) => void = () => {}
  exit: () => void = () => {}
  send(m: ToEngine) { this.sent.push(m) }
  onMessage(l: (m: FromEngine) => void) { this.say = l }
  onExit(l: () => void) { this.exit = l }
  kill() { this.killed = true }
}

const board = { projects: [] } as unknown as Board, settings = { tokenLimit: 5 } as unknown as Settings
let children: FakeChild[], seen: Shown[], host: EngineHost
const latest = () => children.at(-1)!
const crash = () => { latest().exit(); vi.advanceTimersByTime(500) }

beforeEach(() => {
  vi.useFakeTimers(); children = []; seen = [];
  host = new EngineHost({
    start: () => { children.push(new FakeChild()); return latest() },
    onShown: (shown) => seen.push(shown),
  })
})
afterEach(() => { vi.useRealTimers() })

test('remembers the last board and settings', () => {
  expect(host.shown).toEqual({ connection: 'starting' }); host.start(); expect(host.shown).toEqual({ connection: 'starting' })
  latest().say({ type: 'settings', settings }); expect(host.shown).toEqual({ connection: 'starting', settings })
  latest().say({ type: 'board', board }); expect(host.shown).toEqual({ connection: 'live', settings, board }); expect(seen).toHaveLength(2); expect(seen.at(-1)).toBe(host.shown)
})
test('two crashes within a minute are repaired after half a second, the third is not until someone asks', () => {
  host.start(); latest().say({ type: 'board', board })
  for (const started of [2, 3]) {
    latest().exit(); expect(host.shown).toEqual({ connection: 'restarting', board })
    vi.advanceTimersByTime(499); expect(children).toHaveLength(started - 1); vi.advanceTimersByTime(1); expect(children).toHaveLength(started)
  }
  latest().exit(); expect(host.shown).toEqual({ connection: 'failed', board }); vi.advanceTimersByTime(60_000); expect(children).toHaveLength(3)
  host.retry(); expect(host.shown).toEqual({ connection: 'restarting', board }); expect(children).toHaveLength(4)
  crash(); expect(children).toHaveLength(5)
})
test('crashes more than a minute apart are always repaired', () => {
  host.start(); for (let i = 0; i < 5; i++) { crash(); vi.advanceTimersByTime(60_000) }
  expect(children).toHaveLength(6); expect(host.shown.connection).toBe('restarting')
})
test('asking to try again does nothing while it has not given up', () => { host.start(); host.retry(); latest().exit(); host.retry(); expect(children).toHaveLength(1) })
test('a second start does nothing while the engine runs', () => { host.start(); latest().say({ type: 'board', board }); host.start(); expect(children).toHaveLength(1); expect(host.shown.connection).toBe('live') })

test('answers reach the call they belong to, and a failure says nothing about its reason', async () => {
  host.start(); const first = host.call({ method: 'getHistory', args: [] }), second = host.call({ method: 'getLessons', args: [] }), third = host.call({ method: 'rate', args: ['a1', 'up'] })
  const [a, b, c] = latest().sent; expect(c).toEqual({ method: 'rate', args: ['a1', 'up'], id: c!.id })
  latest().say({ type: 'reply', id: b!.id, value: 'b' }); latest().say({ type: 'reply', id: a!.id, value: 'a' }); latest().say({ type: 'reply', id: c!.id, failed: true })
  expect(await Promise.all([first, second])).toEqual(['a', 'b']); await expect(third).rejects.toThrow('The engine could not answer')
})
test('a call that could not be sent is refused and forgotten', async () => {
  host.start(); latest().send = () => { throw new Error('Closed') }; await expect(host.call({ method: 'getHistory', args: [] })).rejects.toThrow('The engine could not be reached'); expect(host['waiting'].size).toBe(0)
})
test('waiting calls are refused by a crash and by a stop, and new ones while nothing runs', async () => {
  const call = () => host.call({ method: 'getHistory', args: [] })
  await expect(call()).rejects.toThrow('The engine is not running')
  host.start(); const crashed = call(); latest().exit(); await expect(crashed).rejects.toThrow('The engine stopped'); await expect(call()).rejects.toThrow('The engine is not running')
  vi.advanceTimersByTime(500); const stopped = call(); host.stop(); await expect(stopped).rejects.toThrow('The engine stopped'); await expect(call()).rejects.toThrow('The engine is not running')
})

test('a stop ends the engine, also when it was about to start again', () => {
  host.start(); host.stop(); expect(latest().killed).toBe(true); latest().exit(); vi.advanceTimersByTime(60_000); expect(children).toHaveLength(1); expect(host.shown.connection).toBe('starting')
  host.start(); latest().exit(); host.stop(); vi.advanceTimersByTime(60_000); expect(children).toHaveLength(2)
})
test('a start while it was about to start again leaves one engine', () => { host.start(); latest().exit(); host.start(); vi.advanceTimersByTime(60_000); expect(children).toHaveLength(2) })
test('after a stop, old numbers are never shown as live', () => {
  host.start(); host.stop(); host.start(); expect(host.shown).toEqual({ connection: 'starting' })
  latest().say({ type: 'board', board }); host.stop(); host.start(); expect(host.shown).toEqual({ connection: 'restarting', board }); expect(seen.at(-1)).toBe(host.shown)
  latest().say({ type: 'board', board }); expect(host.shown.connection).toBe('live')
})
test('what an old engine still says or does changes nothing', () => {
  host.start(); const old = latest(); old.say({ type: 'board', board }); host.stop(); host.start(); const count = seen.length
  old.say({ type: 'board', board }); old.exit(); vi.advanceTimersByTime(500)
  expect(host.shown.connection).toBe('restarting'); expect(seen).toHaveLength(count); expect(children).toHaveLength(2)
})

test('an engine that refuses to start is ended, not started again by itself, and the reason is shown until somebody tries again', async () => {
  host.start(); const first = latest(), waits = host.call({ method: 'getHistory', args: [] }); first.say({ type: 'refused', problem: 'Because of this.' })
  expect(host.shown).toEqual({ connection: 'failed', problem: 'Because of this.' }); expect(first.killed).toBe(true); await expect(waits).rejects.toThrow()
  first.exit(); vi.advanceTimersByTime(60_000); expect(children).toHaveLength(1); expect(host.shown.problem).toBe('Because of this.')
  host.retry(); expect(children).toHaveLength(2); expect(host.shown).toEqual({ connection: 'restarting' }); latest().say({ type: 'board', board }); expect(host.shown).toEqual({ connection: 'live', board })
  latest().say({ type: 'refused', problem: 'Again.' }); host.stop(); host.start(); expect(children).toHaveLength(3); expect(host.shown).toEqual({ connection: 'restarting', board })
})
