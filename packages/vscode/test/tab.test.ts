import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Board } from '@subherd/engine/browser'
import type { Shown } from '@subherd/host/protocol'

/** A stand-in for the parts of VS Code that the tab uses. */
class FakePanel {
  visible = true; disposed = false; reveals = 0
  readonly sent: { type: string }[] = []
  private readonly on: Record<string, ((value?: unknown) => void)[]> = { message: [], state: [], dispose: [] }
  private listen(name: string) { return (l: () => void) => { this.on[name]!.push(l); return { dispose: () => { this.on[name] = this.on[name]!.filter((x) => x !== l) } } } }
  readonly onDidChangeViewState = this.listen('state'); readonly onDidDispose = this.listen('dispose')
  readonly webview = { html: '', options: {} as Record<string, unknown>, cspSource: 'https://files.example', asWebviewUri: (u: string) => u, onDidReceiveMessage: this.listen('message'), postMessage: async (m: { type: string }) => { this.sent.push(m); return true } }
  say(message: unknown) { for (const l of this.on.message!) l(message) }
  see(visible: boolean) { this.visible = visible; for (const l of this.on.state!) l() }
  reveal() { this.reveals++; if (!this.visible) this.see(true) }
  dispose() { this.disposed = true; for (const l of this.on.dispose!) l() }
}
const vs = vi.hoisted(() => ({ create: () => undefined as unknown, tabs: [] as { input: unknown }[], closed: [] as unknown[] }))
vi.mock('vscode', () => {
  class TabInputWebview { constructor(readonly viewType: string) {} }
  return {
    TabInputWebview, ViewColumn: { Active: -1 }, Uri: { joinPath: (base: string, name: string) => `${base}/${name}` },
    window: { createWebviewPanel: () => vs.create(), tabGroups: { get all() { return [{ tabs: vs.tabs }] }, close: async (tabs: unknown[]) => { vs.closed.push(...tabs) } } },
  }
})
const { TabInputWebview } = await import('vscode') as unknown as { TabInputWebview: new (type: string) => object }
const { DashboardTab, TAB_TYPE } = await import('../src/tab.js')
const { SIGN_EVERY } = await import('../src/messages.js')

const board = { projects: [] } as unknown as Board
let panels: FakePanel[], seen: boolean[], calls: unknown[], answer: () => Promise<unknown>, retries: number, now: Shown, tab: InstanceType<typeof DashboardTab>
const latest = () => panels.at(-1)!
beforeEach(() => {
  panels = []; seen = []; calls = []; retries = 0; now = { connection: 'live', board }; answer = async () => 'yes'; vs.tabs = []; vs.closed = []
  vs.create = () => { panels.push(new FakePanel()); return latest() }
  tab = new DashboardTab({
    dist: '/dist' as never, addonCommand: 'say "hi" && <go>', removeCommand: 'say "bye"', typeIn: 'a "shell"',
    host: { get shown() { return now }, call: async (c) => { calls.push(c); return answer() }, retry: () => { retries++ } },
    // As `EngineHost` does: an old board is only marked as old by the start.
    onVisible: (visible) => { if (visible && !seen.at(-1)) { now = { ...now, connection: 'restarting' }; tab.shown(now) } seen.push(visible) },
  })
})

afterEach(() => { tab.dispose(); vi.useRealTimers() })

test('a visible page that listens gets a sign of life every two seconds, and no other', () => {
  vi.useFakeTimers(); const signs = () => panels.flatMap((p) => p.sent).filter((m) => m.type === 'alive').length, wait = () => { vi.advanceTimersByTime(3 * SIGN_EVERY) }
  expect(SIGN_EVERY).toBe(2_000); tab.open(); wait(); expect(signs()).toBe(0); latest().say({ type: 'ready' }); wait(); expect(signs()).toBe(3)
  latest().see(false); wait(); latest().see(true); wait(); expect(signs()).toBe(3); latest().say({ type: 'ready' }); latest().say({ type: 'ready' }); wait(); expect(signs()).toBe(6)
  latest().dispose(); wait(); tab.open(); wait(); expect(signs()).toBe(6); latest().say({ type: 'ready' }); tab.dispose(); wait(); expect(signs()).toBe(6)
})
test('the page is named after the app', () => { tab.open(); expect(latest().webview.html).toContain('<title>Subherd</title>') })
test('the page gets nothing until it listens, and never an old board as live', () => {
  tab.open(); tab.shown(now); expect(latest().sent).toEqual([]); latest().say({ type: 'ready' }); expect(seen[0]).toBe(true); expect(latest().sent).toEqual([{ type: 'shown', shown: { connection: 'restarting', board } }])
})
test('a hidden tab gets nothing, and catches up when its new page listens', () => {
  tab.open(); const panel = latest(); panel.say({ type: 'ready' }); panel.see(false); expect(seen.at(-1)).toBe(false)
  const count = panel.sent.length; tab.shown(now); panel.see(true); expect(panel.sent).toHaveLength(count); panel.say({ type: 'ready' }); expect(panel.sent).toHaveLength(count + 1); expect(panel.sent.at(-1)).toMatchObject({ shown: { connection: 'restarting' } })
})
test('each page learns why there is no add-on, as soon as it listens or when that changes', () => {
  const told = () => latest().sent.filter((m) => m.type === 'addon'); tab.open(); tab.setAddonProblem('Full'); expect(told()).toEqual([]); latest().say({ type: 'ready' }); expect(told()).toEqual([{ type: 'addon', problem: 'Full' }])
  tab.setAddonProblem('Full'); expect(told()).toHaveLength(1); latest().see(false); latest().see(true); latest().say({ type: 'ready' }); expect(told()).toHaveLength(2); tab.setAddonProblem(undefined); expect(told().at(-1)).toEqual({ type: 'addon' })
  latest().see(false); latest().see(true); latest().say({ type: 'ready' }); expect(told()).toHaveLength(3)
})
test('a run is opened as soon as the page listens, and once', () => {
  const runs = () => latest().sent.filter((m) => m.type === 'open-run')
  tab.open('a1'); expect(runs()).toEqual([]); latest().say({ type: 'ready' }); expect(runs()).toEqual([{ type: 'open-run', runId: 'a1' }]); latest().say({ type: 'ready' }); expect(runs()).toHaveLength(1)
  tab.open('a2'); expect(runs().at(-1)).toEqual({ type: 'open-run', runId: 'a2' })
  latest().see(false); tab.open('a3'); expect(runs()).toHaveLength(2); latest().say({ type: 'ready' }); expect(runs().at(-1)).toEqual({ type: 'open-run', runId: 'a3' }); expect(panels).toHaveLength(1); expect(latest().reveals).toBe(2)
})
test('a page that is hidden before its first word arrives gets the wanted run when it is loaded again', () => {
  tab.open('a1'); const panel = latest(); panel.see(false); panel.say({ type: 'ready' }); panel.see(true); expect(panel.sent).toEqual([])
  panel.say({ type: 'ready' }); expect(panel.sent.map((m) => m.type)).toEqual(['shown', 'open-run'])
})
test('only checked calls reach the engine, and a failure says nothing about its reason', async () => {
  tab.open(); const { sent } = latest(); latest().say('call'); latest().say({ type: 'call', id: 'x', method: 'getHistory', args: [] }); expect(sent).toEqual([])
  latest().say({ type: 'call', id: 1, method: 'deleteAll', args: [] }); expect(sent).toEqual([{ type: 'reply', id: 1, failed: true }]); expect(calls).toEqual([])
  latest().say({ type: 'call', id: 2, method: 'getHistory', args: [] }); await vi.waitFor(() => expect(sent.at(-1)).toEqual({ type: 'reply', id: 2, value: 'yes' })); expect(calls).toEqual([{ method: 'getHistory', args: [] }])
  answer = async () => { throw new Error('secret') }; latest().say({ type: 'call', id: 3, method: 'getHistory', args: [] }); await vi.waitFor(() => expect(sent.at(-1)).toEqual({ type: 'reply', id: 3, failed: true }))
  latest().say({ type: 'retry' }); expect(retries).toBe(1)
})
test('an answer that comes after the tab was closed is dropped', async () => {
  tab.open(); const old = latest(); let finish = (_: unknown) => {}; answer = () => new Promise((r) => { finish = r }); old.say({ type: 'call', id: 1, method: 'getHistory', args: [] }); old.dispose(); expect(seen.at(-1)).toBe(false)
  tab.open(); finish('late'); await new Promise((r) => setTimeout(r)); expect(panels).toHaveLength(2); expect(latest().sent).toEqual([])
})
test('the page may load only its own two files, and the command is text in it', () => {
  tab.open(); const { html, options } = latest().webview; expect(options).toEqual({ enableScripts: true, enableForms: false, enableCommandUris: false, localResourceRoots: ['/dist'] })
  expect(html).toContain('data-addon-command="say &quot;hi&quot; &amp;&amp; &lt;go>" data-remove-command="say &quot;bye&quot;" data-type-in="a &quot;shell&quot;"'); expect(html.match(/(?:src|href)="[^"]+"/g)).toEqual(['href="/dist/screens.css"', 'src="/dist/screens.js"'])
  const nonce = /'nonce-([^']+)'/.exec(html)![1]; expect(html).toContain(`<script nonce="${nonce}"`); tab.dispose(); tab.open(); expect(latest().webview.html).not.toContain(nonce)
})
test('a tab that comes back is used, a second one is not', async () => {
  const back = new FakePanel(); await tab.deserializeWebviewPanel(back as never); expect(back.webview.html).toContain('screens.js'); tab.open(); expect(panels).toEqual([]); expect(back.reveals).toBe(1)
  const other = new FakePanel(); await tab.deserializeWebviewPanel(other as never); expect(other.disposed).toBe(true); expect(back.disposed).toBe(false); expect(seen).not.toContain(false)
})
test('a tab that VS Code has not handed over yet is closed when a new one opens, and no other', () => {
  const ours = { input: new TabInputWebview(`mainThreadWebview-${TAB_TYPE}`) }; vs.tabs = [{ input: undefined }, { input: new TabInputWebview('mainThreadWebview-other') }, ours]; tab.open(); expect(vs.closed).toEqual([ours])
})
test('the end of the extension leaves the tab open, so that VS Code brings it back', () => { tab.open(); tab.dispose(); expect(latest().disposed).toBe(false); latest().say({ type: 'ready' }); expect(latest().sent).toEqual([]) })
test('VS Code starts the extension for its command and for a tab that comes back, and for nothing else', () => {
  const { activationEvents, contributes } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { activationEvents: string[]; contributes: { commands: { command: string }[] } }
  expect(activationEvents).toEqual([`onWebviewPanel:${TAB_TYPE}`]); expect(contributes.commands.map((c) => c.command)).toEqual(['subherd.open'])
})
