import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@subherd/engine/browser'
import type { Shown } from '@subherd/host/protocol'
import { board, card, finished, NOW } from '../../ui/test/made-up.js'
import type { Row } from '../src/list.js'

/** A stand-in for the parts of VS Code that the list uses. */
const vs = vi.hoisted(() => ({ view: undefined as unknown as { visible: boolean; message?: string; badge?: { value: number; tooltip: string }; disposed: boolean }, see: (_: boolean) => {}, contexts: [] as unknown[], refuse: false }))
vi.mock('vscode', () => ({
  EventEmitter: class { private readonly on: ((v: unknown) => void)[] = []; event = (l: () => void) => { this.on.push(l) }; fire(v?: unknown) { for (const l of this.on) l(v) } dispose() {} },
  TreeItem: class { constructor(readonly label: string, readonly collapsibleState: number) {} }, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: class { constructor(readonly id: string, readonly color?: unknown) {} }, ThemeColor: class { constructor(readonly id: string) {} },
  commands: { executeCommand: async (...args: unknown[]) => { vs.contexts.push(args); if (vs.refuse) throw new Error('no') } },
  window: { createTreeView: () => {
    const on: ((e: { visible: boolean }) => void)[] = []
    vs.view = { visible: false, disposed: false }; vs.see = (visible) => { vs.view.visible = visible; for (const l of on) l({ visible }) }
    return Object.assign(vs.view, { onDidChangeVisibility: (l: () => void) => { on.push(l); return { dispose() {} } }, dispose() { vs.view.disposed = true } })
  } },
}))
const { AgentList, LIST } = await import('../src/list-view.js')

const live = (...running: Parameters<typeof card>[0][]): Shown => ({ connection: 'live', board: board([{ name: 'shop', running: running.map(card) }]), settings: DEFAULT_SETTINGS })
const long = { status: 'long-step', openCall: { name: 'Bash', startedAt: NOW } } as const
let now: Shown, seen: boolean[], draws: number, list: InstanceType<typeof AgentList>
const rows = () => list.getChildren(), item = (row: Row = rows()[0]!) => list.getTreeItem(row) as unknown as Record<string, unknown>
/** Shows something and waits until its rows had their turn. */
const show = (what: Shown) => { list.shown(what); vi.advanceTimersByTime(1_000) }
beforeEach(() => {
  vi.useFakeTimers({ now: NOW }); vs.contexts = []; vs.refuse = false; seen = []; draws = 0; now = live({})
  // As `EngineHost` does: an old board is only marked as old by the start.
  list = new AgentList({ host: { get shown() { return now } }, onVisible: (visible) => { if (visible && !seen.at(-1)) { now = { ...now, connection: 'restarting' }; list.shown(now) } seen.push(visible) } })
  list.onDidChangeTreeData(() => { draws++ })
})
afterEach(() => { list.dispose(); vi.useRealTimers() })

test('nothing happens until the list can be seen, and then an old board is never live', () => {
  expect(seen).toEqual([]); expect(rows()).toEqual([]); expect(vs.view.badge).toBeUndefined()
  vs.see(true); expect(seen).toEqual([true]); expect(vs.view.message).toMatch(/^Reconnecting/); expect(vs.view.badge).toBeUndefined(); expect(rows()).toHaveLength(1)
  list.shown(live({})); expect(vs.view.message).toBeUndefined(); expect(vs.view.badge).toEqual({ value: 1, tooltip: '1 subagent running' }); vs.see(false); expect(seen).toEqual([true, false])
})
test('it draws again only for what it shows, and minutes count', () => {
  vs.see(true); list.shown(live({})); draws = 0; list.shown(live({ roundTokens: { ...card().roundTokens, output: 999_999 } })); vi.advanceTimersByTime(60_000); expect(draws).toBe(0)
  list.shown(live({ activity: 'Other' })); expect(draws).toBe(1); vi.advanceTimersByTime(1_000); list.shown(live({ ...long, openCall: { name: 'Bash', startedAt: Date.now() } })); expect(draws).toBe(2)
  vi.advanceTimersByTime(50_000); expect(draws).toBe(2); vi.advanceTimersByTime(15_000); expect(draws).toBe(3); expect(item().description).toBe('Bash, 1 min')
  // Old numbers stand still, and a hidden list needs no clock.
  list.shown({ ...live({ ...long, openCall: { name: 'Bash', startedAt: Date.now() - 65_000 } }), connection: 'restarting' }); draws = 0; vi.advanceTimersByTime(300_000); expect(draws).toBe(0); vs.see(false); expect(vi.getTimerCount()).toBe(0)
})
test('it draws once a second at most: the first change at once, and then the newest', () => {
  vs.see(true); list.shown(live({})); vi.advanceTimersByTime(2_000); draws = 0; const step = (n: number) => list.shown(live({ activity: `Step ${n}` }))
  step(1); expect(draws).toBe(1); expect(item().description).toBe('50% · Step 1'); for (let n = 2; n <= 4; n++) { vi.advanceTimersByTime(250); step(n) } expect(draws).toBe(1); expect(item().description).toBe('50% · Step 1')
  vi.advanceTimersByTime(250); expect(draws).toBe(2); expect(item().description).toBe('50% · Step 4'); for (let n = 5; n < 45; n++) { step(n); vi.advanceTimersByTime(250) } expect(draws).toBe(12); vi.advanceTimersByTime(1_000); expect(item().description).toBe('50% · Step 44')
  vi.advanceTimersByTime(2_000); const last = draws; step(50); expect(draws).toBe(last + 1)
})
test('rows that wait for their turn never look live when they are old', () => {
  vs.see(true); list.shown(live({})); vi.advanceTimersByTime(2_000); list.shown(live({ activity: 'One' })); const two = live({ activity: 'Two' }); list.shown({ ...two, connection: 'restarting' }); expect(vs.view.message).toMatch(/^Reconnecting/); expect(vs.view.badge).toBeUndefined()
  // The connection is back, but not yet the rows.
  list.shown(two); expect(vs.view.message).toMatch(/^Reconnecting/); vi.advanceTimersByTime(1_000); expect(vs.view.message).toBeUndefined(); expect(item().description).toBe('50% · Two')
  vi.advanceTimersByTime(2_000); list.shown(live({ activity: 'Three' })); list.shown({ ...two, connection: 'failed' }); expect(rows()).toHaveLength(1); expect(vs.view.message).toMatch(/^Reconnecting/); vi.advanceTimersByTime(1_000); expect(rows()).toEqual([]); expect(vs.view.message).toBeUndefined()
})
test.each(['stopped', 'dispose'] as const)('nothing is left running after %s, also when a change was waiting', (end) => {
  vs.see(true); list.shown(live({})); vi.advanceTimersByTime(2_000); list.shown(live({ activity: 'One' })); list.shown(live({ activity: 'Two' })); vs.see(false); list[end](); expect(vi.getTimerCount()).toBe(0)
  if (end === 'dispose') { list.shown(live({ activity: 'Three' })); expect(vi.getTimerCount()).toBe(0) } else { expect(vs.view.badge).toBeUndefined(); now = live({ activity: 'Two' }); vs.see(true); vi.advanceTimersByTime(1_000); expect(item().description).toBe('50% · Two') }
})
test('when VS Code refuses the text for an empty list, it is asked again', async () => {
  const refused: unknown[] = [], note = (e: unknown) => { refused.push(e) }; process.on('unhandledRejection', note); vs.refuse = true; vs.see(true); list.shown(live()); vi.useRealTimers(); await new Promise((r) => setTimeout(r, 20)); process.off('unhandledRejection', note); expect(refused).toEqual([])
  vs.refuse = false; vs.contexts = []; list.shown(live()); list.shown(live()); expect(vs.contexts).toEqual([['setContext', LIST, 'none']])
})
test('the badge counts running agents, also while the list is hidden, and goes when nobody counts any more', () => {
  list.shown(live({}, { id: 'b' })); expect(vs.view.badge).toEqual({ value: 2, tooltip: '2 subagents running' }); list.shown(live()); expect(vs.view.badge).toBeUndefined()
  list.shown(live({})); expect(vs.view.badge).toBeDefined(); list.stopped(); expect(vs.view.badge).toBeUndefined(); list.dispose(); expect(vs.view.disposed).toBe(true)
})
test('a list that stays in sight while the engine is stopped stands still, and goes on with the next numbers', () => {
  vs.see(true); show(live({ ...long, openCall: { name: 'Bash', startedAt: Date.now() } })); list.stopped(); draws = 0; expect(vi.getTimerCount()).toBe(0); vi.advanceTimersByTime(600_000); expect(draws).toBe(0); expect(vs.view.badge).toBeUndefined()
  show(live({ ...long, openCall: { name: 'Bash', startedAt: Date.now() } })); expect(vs.view.badge).toBeDefined(); draws = 0; vi.advanceTimersByTime(65_000); expect(draws).toBe(1); expect(item().description).toBe('Bash, 1 min'); vs.see(false); expect(vi.getTimerCount()).toBe(0)
})
test('a row is plain text with an icon and a click that opens its run', () => {
  vs.see(true); show(live({ agentType: '$(alert) **x**' })); const row = item()
  expect(row).toMatchObject({ label: '$(alert) **x**', id: 'run:a1', collapsibleState: 0, iconPath: { id: 'play', color: { id: 'charts.blue' } }, command: { command: 'subherd.openRun', arguments: ['a1'] }, accessibilityInformation: { label: rows()[0]!.spoken } }); expect(row.tooltip).toBeUndefined()
})
test('the tooltip has the numbers of the moment, and as plain text', () => {
  vs.see(true); list.shown(live({})); const row = rows()[0]!, first = list.getTreeItem(row); list.shown(live({ roundTokens: { ...card().roundTokens, output: 900_000 } })); vi.advanceTimersByTime(60_000)
  expect(list.resolveTreeItem(first, row).tooltip).toBe('my-bug-finder\nWorking, 50%\nRunning tests\n900k tokens, 10m 40s'); list.shown(live()); expect(list.resolveTreeItem(list.getTreeItem(row), row).tooltip).toBe(row.tooltip)
})
test('finished agents are in a closed group, projects are open ones', () => {
  vs.see(true); show({ connection: 'live', board: board([{ name: 'shop', finished: [finished()] }, { name: 'site', running: [card({ id: 'b' })] }]) }); const [shop] = rows()
  expect(item(shop)).toMatchObject({ label: 'shop', collapsibleState: 2 }); expect(item(shop).command).toBeUndefined(); const [group] = list.getChildren(shop); expect(item(group)).toMatchObject({ label: 'Finished (1)', collapsibleState: 1 }); expect(list.getChildren(group)).toHaveLength(1)
})
test('it tells VS Code which text an empty list shows', () => {
  const last = () => vs.contexts.at(-1); vs.see(true); list.shown(live()); expect(last()).toEqual(['setContext', 'subherd.list', 'none']); const count = vs.contexts.length; list.shown(live()); expect(vs.contexts).toHaveLength(count)
  show({ ...live({}), connection: 'failed' }); expect(last()).toEqual(['setContext', 'subherd.list', 'failed']); expect(rows()).toEqual([]); list.shown(live({})); expect(last()).toEqual(['setContext', 'subherd.list', ''])
})
test('the manifest has the view, its texts and its title button', () => {
  const { activationEvents, contributes } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))
  const [container] = contributes.viewsContainers.activitybar; expect(contributes.views[container.id].map((v: { id: string }) => v.id)).toEqual([LIST]); expect(contributes.viewsWelcome).toEqual([
    { view: LIST, when: 'subherd.list == none', contents: 'No subagents running. Start one in Claude Code and it appears here.' },
    { view: LIST, when: 'subherd.list == hidden', contents: 'Only hidden built-in agents are running.' },
    { view: LIST, when: 'subherd.list == failed', contents: 'The dashboard stopped reading your logs.\n[Try again](command:subherd.retry)' },
  ])
  expect(contributes.menus['view/title']).toEqual([{ command: 'subherd.open', when: `view == ${LIST}`, group: 'navigation' }]); expect(activationEvents).toEqual(['onWebviewPanel:subherd.tab'])
})
