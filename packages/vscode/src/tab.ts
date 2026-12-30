import { randomBytes } from 'node:crypto'
import * as vscode from 'vscode'
import { APP_ID, APP_NAME } from '@subherd/engine/browser'
import type { EngineHost } from '@subherd/host/engine-host'
import { readCall, type AddonCommands, type Shown } from '@subherd/host/protocol'
import { readPage, SIGN_EVERY, type FromPage, type ToPage } from './messages.js'

/** The manifest names it too: VS Code starts the extension when it brings back a tab of this type. */
export const TAB_TYPE = `${APP_ID}.tab`

interface Options extends AddonCommands {
  /** The folder with the built screens, the only one the page may read from. */
  dist: vscode.Uri
  host: Pick<EngineHost, 'shown' | 'call' | 'retry'>
  /** Starts the engine before it returns, so that numbers from before a stop never look live. */
  onVisible(visible: boolean): void
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

/** The dashboard in an editor tab, at most one in a window. */
export class DashboardTab implements vscode.WebviewPanelSerializer {
  private panel?: vscode.WebviewPanel
  /** Whether the page listens. VS Code unloads it while the tab is hidden. */
  private ready = false
  /** Tells the page that the extension is still there: when VS Code restarts its extensions, nobody else would. */
  private signs?: ReturnType<typeof setInterval>
  /** A run to open as soon as the page listens. */
  private wanted?: string
  /** Why there is no add-on to install. */
  private addonProblem?: string
  private readonly listeners: vscode.Disposable[] = []

  constructor(private readonly o: Options) {}

  /** Opens the tab or brings it to the front, with the details of a run if one is given. */
  open(runId?: string): void {
    this.wanted = runId
    if (this.panel) this.panel.reveal()
    else {
      this.closeUnseen()
      this.adopt(vscode.window.createWebviewPanel(TAB_TYPE, APP_NAME, vscode.ViewColumn.Active))
    }
    this.openWanted()
  }

  /** VS Code brings the tab back after a restart. */
  async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
    if (!this.panel) return this.adopt(panel)
    panel.dispose()
    this.panel.reveal()
  }

  shown(shown: Shown): void {
    if (this.ready && this.panel?.visible) this.send({ type: 'shown', shown })
  }

  setAddonProblem(problem: string | undefined): void {
    if (problem === this.addonProblem) return
    this.addonProblem = problem
    if (this.ready) this.sendAddon()
  }

  /** Leaves the tab open: VS Code also calls this before a restart, and brings the tab back after it. */
  dispose(): void {
    this.forget()
  }

  /** After a restart, VS Code hands over a tab only once it is looked at. Until then it can't be used, only closed. */
  private closeUnseen(): void {
    const unseen = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter(({ input }) => input instanceof vscode.TabInputWebview && input.viewType.endsWith(TAB_TYPE))
    if (unseen.length) vscode.window.tabGroups.close(unseen, true).then(undefined, () => {})
  }

  private adopt(panel: vscode.WebviewPanel): void {
    this.panel = panel
    this.listeners.push(
      panel.webview.onDidReceiveMessage((message: unknown) => { const read = readPage(message); if (read) this.answer(read) }),
      panel.onDidChangeViewState(() => { if (!panel.visible) this.listens(false); this.look() }),
      panel.onDidDispose(() => { this.forget(); this.o.onVisible(false) }),
    )
    panel.webview.options = { enableScripts: true, enableForms: false, enableCommandUris: false, localResourceRoots: [this.o.dist] }
    panel.webview.html = this.page(panel.webview)
    this.look()
  }

  private forget(): void {
    this.panel = undefined
    this.listens(false)
    for (const listener of this.listeners.splice(0)) listener.dispose()
  }

  private listens(ready: boolean): void {
    this.ready = ready
    clearInterval(this.signs)
    if (ready) this.signs = setInterval(() => this.send({ type: 'alive' }), SIGN_EVERY)
  }

  private look(): void {
    if (!this.panel) return
    this.o.onVisible(this.panel.visible)
    this.shown(this.o.host.shown)
  }

  private answer(message: FromPage): void {
    if (message.type === 'retry') return this.o.host.retry()
    if (message.type === 'ready') {
      // A page that is hidden by now is unloaded, and says this again when it is back.
      if (!this.panel?.visible) return
      this.listens(true)
      this.look()
      if (this.addonProblem !== undefined) this.sendAddon()
      return this.openWanted()
    }
    const { id, method, args } = message, call = readCall(method, args), { panel } = this
    /** The tab may have been closed by then, and another one opened. */
    const reply = (result: { value: unknown } | { failed: true }) => { if (this.panel === panel) this.send({ type: 'reply', id, ...result }) }
    // The page learns only that it failed: the reason could hold text from a log.
    const failed = () => reply({ failed: true })
    if (call) this.o.host.call(call).then((value) => reply({ value }), failed)
    else failed()
  }

  private openWanted(): void {
    if (this.wanted === undefined || !this.ready || !this.panel?.visible) return
    this.send({ type: 'open-run', runId: this.wanted })
    this.wanted = undefined
  }

  private sendAddon(): void {
    this.send({ type: 'addon', ...(this.addonProblem === undefined ? {} : { problem: this.addonProblem }) })
  }

  private send(message: ToPage): void {
    this.panel?.webview.postMessage(message).then(undefined, () => {})
  }

  private page(webview: vscode.Webview): string {
    const nonce = randomBytes(18).toString('base64')
    const file = (name: string) => escape(webview.asWebviewUri(vscode.Uri.joinPath(this.o.dist, name)).toString())
    const rules = `default-src 'none'; script-src 'nonce-${nonce}'; style-src ${webview.cspSource}; img-src data:; base-uri 'none'; form-action 'none'`
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${escape(rules)}" />
    <title>${APP_NAME}</title>
    <link rel="stylesheet" href="${file('screens.css')}" />
  </head>
  <body>
    <div id="root" data-addon-command="${escape(this.o.addonCommand)}" data-remove-command="${escape(this.o.removeCommand)}" data-type-in="${escape(this.o.typeIn)}"></div>
    <script nonce="${nonce}" src="${file('screens.js')}"></script>
  </body>
</html>`
  }
}
