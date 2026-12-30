import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { copyAddon } from '../../addon/copy.mjs'
import { refuse, refuseNothing } from '../../engine/test/refuse.js'

vi.mock('node:fs/promises', async (original) => (await import('../../engine/test/refuse.js')).refusing(await original()))
const engines = vi.hoisted(() => ({ did: [] as string[] }))
vi.mock('../src/engine-child.js', () => ({ forkEngine: () => { engines.did.push('start'); return { send() {}, onMessage() {}, onExit() {}, kill() { engines.did.push('stop') } } } }))

/** A stand-in for the parts of VS Code that the extension uses, with one tab. */
const vs = vi.hoisted(() => ({ commands: {} as Record<string, () => void>, sent: [] as { type: string; problem?: string }[], html: '', say: (_: unknown) => {}, see: (_: boolean) => {}, seeList: (_: boolean) => {}, env: { remoteName: undefined as string | undefined, uiKind: 1 }, asked: [] as { args: unknown[]; answer(): void }[] }))
vi.mock('vscode', () => {
  const nothing = { dispose() {} }
  const makePanel = () => {
    const panel = {
      visible: true, reveal() {}, onDidDispose: () => nothing, onDidChangeViewState: (l: () => void) => { vs.see = (visible) => { panel.visible = visible; l() }; return nothing },
      webview: { options: {}, cspSource: '', asWebviewUri: (u: string) => u, set html(text: string) { vs.html = text }, onDidReceiveMessage: (l: (m: unknown) => void) => { vs.say = l; return nothing }, postMessage: async (m: { type: string }) => { vs.sent.push(m); return true } },
    }
    return panel
  }
  return {
    EventEmitter: class { event = () => nothing; fire() {} dispose() {} }, TabInputWebview: class {}, ViewColumn: { Active: -1 }, Uri: { joinPath: (base: string, name: string) => `${base}/${name}` },
    env: vs.env, UIKind: { Desktop: 1, Web: 2 },
    commands: { executeCommand: (...args: unknown[]) => new Promise<void>((resolve) => { vs.asked.push({ args, answer: resolve }) }), registerCommand: (name: string, run: () => void) => { vs.commands[name] = run; return nothing } },
    window: { createTreeView: () => ({ onDidChangeVisibility: (l: (e: { visible: boolean }) => void) => { vs.seeList = (visible) => l({ visible }); return nothing }, dispose() {} }), createWebviewPanel: makePanel, registerWebviewPanelSerializer: () => nothing, tabGroups: { all: [], close: async () => {} } },
  }
})
const { activate, deactivate } = await import('../src/extension.js')

let dir: string, subscriptions: { dispose(): void }[]
const built = mkdtempSync(join(tmpdir(), 'built-'))
beforeAll(() => copyAddon(built), 60_000)
afterAll(() => rmSync(built, { recursive: true, force: true }))
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'extension-')); vi.stubEnv('SUBHERD_HOME', join(dir, 'data')); vs.sent = []; subscriptions = []; engines.did = []; vs.asked = []; Object.assign(vs.env, { remoteName: undefined, uiKind: 1 })
  cpSync(join(built, 'addon'), join(dir, 'dist', 'addon'), { recursive: true })
  start()
})
const start = () => activate({ extensionPath: dir, extensionUri: dir, subscriptions } as never)
afterEach(() => { vi.useRealTimers(); for (const s of subscriptions) s.dispose(); refuseNothing(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }) })
const placed = () => existsSync(join(dir, 'data', 'addon', '.claude-plugin', 'plugin.json')), problems = () => vs.sent.flatMap((m) => (m.type === 'addon' ? [m.problem] : []))

test('when the add-on cannot be placed the page learns why, and the next look tries again', async () => {
  refuse('rename', ['plugin.json'], { code: 'ENOSPC' }); vs.commands['subherd.open']!(); vs.say({ type: 'ready' })
  await vi.waitFor(() => expect(problems()).toEqual(['The add-on could not be prepared. The disk is full. Come back to this tab later to try again.'])); expect(placed()).toBe(false)
  vs.see(false); vs.see(true); vs.say({ type: 'ready' }); await vi.waitFor(() => expect(problems().at(-1)).toBeUndefined()); expect(placed()).toBe(true)
})
test('the page says that another copy is preparing the add-on, and nothing once that is done', async () => {
  mkdirSync(join(dir, 'data')); writeFileSync(join(dir, 'data', 'addon.lock'), ''); vs.commands['subherd.open']!(); vs.say({ type: 'ready' })
  await vi.waitFor(() => expect(problems()).toEqual(['The add-on could not be prepared. Another copy of the app is preparing it. Come back to this tab later to try again.']), 5_000)
  cpSync(join(dir, 'dist', 'addon'), join(dir, 'data', 'addon'), { recursive: true }); vs.see(false); vs.see(true); vs.say({ type: 'ready' }); await vi.waitFor(() => expect(problems().at(-1)).toBeUndefined())
})
test('a window that closes waits until the add-on is in its place', async () => {
  const lock = join(dir, 'data', 'addon.lock'); await deactivate(); expect(placed()).toBe(false)
  mkdirSync(join(dir, 'data')); writeFileSync(lock, ''); vs.commands['subherd.open']!(); rmSync(lock); await deactivate(); expect(placed()).toBe(true); expect(existsSync(lock)).toBe(false)
})
test('the page learns that the add-on is in use, and nothing more once it is free', async () => {
  cpSync(join(dir, 'dist', 'addon'), join(dir, 'data', 'addon'), { recursive: true }); refuse('readFile', ['data', 'addon', '.claude-plugin', 'plugin.json'], { code: 'EBUSY', times: Infinity }); vs.commands['subherd.open']!(); vs.say({ type: 'ready' })
  expect(engines.did).toEqual(['start']); await vi.waitFor(() => expect(problems()).toEqual(["The add-on could not be prepared. The one that is there is in use, or can't be read. Come back to this tab later to try again."]), 5_000)
  refuseNothing(); vs.see(false); vs.see(true); vs.say({ type: 'ready' }); await vi.waitFor(() => expect(problems().at(-1)).toBeUndefined())
}, 10_000)
test('nothing is said about an add-on that was placed', async () => {
  vs.commands['subherd.open']!(); vs.say({ type: 'ready' }); await vi.waitFor(() => expect(placed()).toBe(true)); await new Promise((r) => setTimeout(r, 50)); expect(problems()).toEqual([]); expect(vs.html).toContain('claude plugin install')
})

const signs = () => vs.asked.filter(({ args }) => args[1] === 'subherd.asked')
test.each([['a remote window', { remoteName: 'ssh-remote' }], ['VS Code in a browser', { uiKind: 2 }]])('in %s the engine stops when the window is gone, also with only the list, and comes back with it', async (_, env) => {
  vi.useFakeTimers(); Object.assign(vs.env, env); start(); vs.seeList(true); vi.advanceTimersByTime(80_000); expect(engines.did).toEqual(['start', 'stop']); expect(signs()).toHaveLength(1)
  signs()[0]!.answer(); await vi.advanceTimersByTimeAsync(0); expect(engines.did).toEqual(['start', 'stop', 'start'])
})
test('a window on this computer is never asked', () => { vi.useFakeTimers(); vs.seeList(true); vs.commands['subherd.open']!(); vi.advanceTimersByTime(600_000); expect(engines.did).toEqual(['start']); expect(signs()).toEqual([]) })
