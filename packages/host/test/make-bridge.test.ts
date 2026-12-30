import { build } from 'esbuild'
import { join } from 'node:path'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Board, Settings } from '../../engine/src/browser.js'
import type { Bridge } from '../../ui/src/bridge.js'
import { makeBridge } from '../src/make-bridge.js'
import { readCall, type Method, type Shown } from '../src/protocol.js'

const board = { projects: [] } as unknown as Board, settings = (tokenLimit: number) => ({ tokenLimit }) as unknown as Settings
let listeners: Set<(s: Shown) => void>, calls: { method: Method; args: unknown[] }[], retry: () => void, bridge: Bridge
const show = (shown: Shown) => { for (const l of listeners) l(shown) }
beforeEach(() => {
  listeners = new Set(); calls = []; retry = vi.fn()
  bridge = makeBridge({ platform: 'linux', addonCommand: 'install it', removeCommand: 'remove it', typeIn: 'PowerShell', version: '1.2.3', retry, call: async (method, args) => { calls.push({ method, args }); return 'answer' }, onShown: (l) => { listeners.add(l); return () => { listeners.delete(l) } } })
})

test('every call goes out by name, and is one that is accepted at the other end', async () => {
  const patch = { tokenLimit: 5 }
  expect(await Promise.all([bridge.getDetails('a1'), bridge.getDetails('a1', ['c1']), bridge.getHistory(), bridge.changeSettings(patch), bridge.getLessons(), bridge.rate('a1', null), bridge.dismiss('i1', true)])).toEqual(Array(7).fill('answer'))
  expect(calls).toEqual([
    { method: 'getDetails', args: ['a1', []] }, { method: 'getDetails', args: ['a1', ['c1']] }, { method: 'getHistory', args: [] }, { method: 'changeSettings', args: [patch] },
    { method: 'getLessons', args: [] }, { method: 'rate', args: ['a1', null] }, { method: 'dismiss', args: ['i1', true] },
  ])
  for (const { method, args } of calls) expect(readCall(method, args)).toEqual({ method, args })
})
test('knows where it runs, its version and how to install and remove the add-on, and passes on a wish to try again', () => {
  expect([bridge.platform, bridge.addonCommand, bridge.removeCommand, bridge.typeIn, bridge.version]).toEqual(['linux', 'install it', 'remove it', 'PowerShell', '1.2.3']); bridge.retry(); expect(retry).toHaveBeenCalledOnce()
})
test('boards are passed on once there is one, connections always', () => {
  const boards: Board[] = [], connections: string[] = []; const stop = bridge.onBoard((b) => boards.push(b)); bridge.onConnection((c) => connections.push(c))
  show({ connection: 'starting' }); show({ connection: 'live', board }); expect(boards).toEqual([board]); expect(connections).toEqual(['starting', 'live'])
  stop(); show({ connection: 'live', board }); expect(boards).toHaveLength(1); expect(connections).toHaveLength(3)
})
test('a connection comes with its problem, if it has one', () => {
  const seen: unknown[] = []; bridge.onConnection((...said) => seen.push(said)); show({ connection: 'failed', problem: 'Because.' }); show({ connection: 'live' }); expect(seen).toEqual([['failed', 'Because.'], ['live', undefined]])
})
test('settings are passed on only when they changed, to each listener', () => {
  const first: Settings[] = [], second: Settings[] = []; const stop = bridge.onSettings((s) => first.push(s))
  show({ connection: 'starting' }); show({ connection: 'live', settings: settings(1) }); show({ connection: 'live', board, settings: settings(1) }); expect(first).toEqual([settings(1)])
  bridge.onSettings((s) => second.push(s)); show({ connection: 'live', settings: settings(1) }); expect([first.length, second.length]).toEqual([1, 1])
  show({ connection: 'live', settings: settings(2) }); expect(first).toEqual([settings(1), settings(2)]); stop(); show({ connection: 'live', settings: settings(3) }); expect([first.length, second.length]).toEqual([2, 3])
})
test('works in a page, where there is no Node', async () => {
  // Fails when something it needs, directly or not, comes from Node.
  const { errors } = await build({ entryPoints: ['make-bridge.ts', 'protocol.ts'].map((f) => join(import.meta.dirname, '../src', f)), bundle: true, platform: 'browser', write: false, outdir: 'nowhere', logLevel: 'silent' })
  expect(errors).toEqual([])
})
