import * as vscode from 'vscode'
import { APP_ID } from '@subherd/engine/browser'
import type { EngineHost } from '@subherd/host/engine-host'
import type { Shown } from '@subherd/host/protocol'
import { listOf, looksOf, OLD_NUMBERS, type List, type Row } from './list.js'

/** The manifest names these too: VS Code shows its texts for an empty list, depending on this context. */
export const LIST = `${APP_ID}.list`
export const OPEN_RUN = `${APP_ID}.openRun`

/** How often a visible list looks at the clock, for the minutes of a long step. */
const LOOK_EVERY = 5_000
/** How long the rows stay as they are after they were drawn. Drawing them again can close a tooltip. */
const REST = 1_000

interface Options {
  host: Pick<EngineHost, 'shown'>
  /** Starts the engine before it returns, so that numbers from before a stop never look live. */
  onVisible(visible: boolean): void
}

/** The agents in the side bar, as VS Code's own tree. Its texts are plain strings, which VS Code shows as they are. */
export class AgentList implements vscode.TreeDataProvider<Row> {
  private readonly changed = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.changed.event
  private readonly view: vscode.TreeView<Row>
  private latest: Shown = { connection: 'starting' }
  /** The time in the list. It stands still while the numbers are old. */
  private now = Date.now()
  private rows: Row[] = []
  private looks = looksOf([])
  private empty?: List['empty']
  private clock?: ReturnType<typeof setInterval>
  private rest?: ReturnType<typeof setTimeout>
  private disposed = false

  constructor(private readonly o: Options) {
    this.view = vscode.window.createTreeView(LIST, { treeDataProvider: this })
    this.view.onDidChangeVisibility(({ visible }) => this.look(visible))
    // When VS Code restarts its extensions it keeps the old badge, and takes it away only after a new one.
    this.view.badge = { value: 0, tooltip: '' }
    this.view.badge = undefined
  }

  shown(shown: Shown): void {
    this.latest = shown
    if (this.view.visible && !this.disposed) this.clock ??= setInterval(() => this.draw(), LOOK_EVERY)
    this.draw()
  }

  /** Nobody counts any more, so the badge would only be wrong. The list may still be in sight, of a window that lost its connection. */
  stopped(): void {
    this.endClock()
    this.endRest()
    this.view.badge = undefined
  }

  dispose(): void {
    this.disposed = true
    this.endClock()
    this.endRest()
    this.view.dispose()
    this.changed.dispose()
  }

  getChildren(row?: Row): Row[] { return row ? row.children : this.rows }

  getTreeItem({ id, kind, label, description, icon, colour, spoken, runId }: Row): vscode.TreeItem {
    const { None, Collapsed, Expanded } = vscode.TreeItemCollapsibleState
    const item = new vscode.TreeItem(label, { agent: None, finished: Collapsed, project: Expanded }[kind])
    item.id = id
    item.description = description
    item.iconPath = new vscode.ThemeIcon(icon, colour === undefined ? undefined : new vscode.ThemeColor(colour))
    item.accessibilityInformation = { label: spoken }
    if (runId !== undefined) item.command = { command: OPEN_RUN, title: 'Open details', arguments: [runId] }
    return item
  }

  /** Called when the mouse rests on a row. The numbers may have changed since the row was drawn. */
  resolveTreeItem(item: vscode.TreeItem, row: Row): vscode.TreeItem {
    const find = (rows: Row[]): Row | undefined => rows.flatMap((r) => (r.id === row.id ? [r] : find(r.children) ?? []))[0]
    item.tooltip = (find(this.read().rows) ?? row).tooltip
    return item
  }

  private look(visible: boolean): void {
    this.o.onVisible(visible)
    if (visible) this.shown(this.o.host.shown)
    else this.endClock()
  }

  private read(): List {
    if (this.latest.connection === 'live') this.now = Date.now()
    return listOf(this.latest, this.now)
  }

  private endClock(): void {
    clearInterval(this.clock)
    this.clock = undefined
  }

  private endRest(): void {
    clearTimeout(this.rest)
    this.rest = undefined
  }

  private draw(): void {
    if (this.disposed) return
    const { rows, running, message, empty } = this.read(), looks = looksOf(rows)
    this.view.badge = running ? { value: running, tooltip: `${running} subagent${running === 1 ? '' : 's'} running` } : undefined
    if (empty !== this.empty) {
      this.empty = empty
      // Refused, it is asked again with the next look.
      vscode.commands.executeCommand('setContext', LIST, empty).then(undefined, () => { this.empty = undefined })
    }
    if (looks !== this.looks && this.rest) {
      // The rows have to wait. Until they follow, old ones must say that they are old.
      if (this.latest.connection !== 'live') this.say(message ?? OLD_NUMBERS)
      return
    }
    this.say(message)
    if (looks === this.looks) return
    this.looks = looks
    this.rows = rows
    this.changed.fire()
    this.rest = setTimeout(() => { this.rest = undefined; this.draw() }, REST)
  }

  private say(message: string | undefined): void {
    // VS Code lays out the list again for every message, also for the same one.
    if (this.view.message !== message) this.view.message = message
  }
}
