import { join } from 'node:path'
import * as vscode from 'vscode'
import { APP_ID, defaultDataDir, GRACE_VARIABLE } from '@subherd/engine'
import { addonCommands } from '@subherd/host/addon'
import { keepOffering, type Offering } from '@subherd/host/addon-offer'
import { EngineHost } from '@subherd/host/engine-host'
import { forkEngine } from './engine-child.js'
import { Lifetime } from './lifetime.js'
import { AgentList, OPEN_RUN } from './list-view.js'
import { DashboardTab, TAB_TYPE } from './tab.js'

let addon: Offering | undefined

/** Runs when the dashboard or the list is first shown or brought back, never just because VS Code starts. */
export function activate(context: vscode.ExtensionContext): void {
  const dist = join(context.extensionPath, 'dist'), dataDir = defaultDataDir()

  // The dashboard works without it, so nothing waits for this.
  const offering = addon = keepOffering({ source: join(dist, 'addon'), dataDir, platform: process.platform, again: 'Come back to this tab later to try again.' }, (problem) => tab.setAddonProblem(problem))

  const host = new EngineHost({
    start: () => forkEngine(join(dist, 'engine-process.mjs')),
    onShown: (shown) => { tab.shown(shown); list.shown(shown) },
  })
  // A window on this computer can't go away without its extensions. Setting a value that nothing uses is the smallest question that every window answers.
  const canGoAway = vscode.env.remoteName !== undefined || vscode.env.uiKind === vscode.UIKind.Web
  const ask = () => vscode.commands.executeCommand('setContext', `${APP_ID}.asked`, true)
  const lifetime = new Lifetime(
    { start: () => host.start(), stop: () => { host.stop(); list.stopped() } },
    // Tests shorten the wait.
    Number(process.env[GRACE_VARIABLE]) || undefined,
    canGoAway ? ask : undefined,
  )
  const tab = new DashboardTab({
    dist: vscode.Uri.joinPath(context.extensionUri, 'dist'),
    ...addonCommands(dataDir, process.platform),
    host,
    onVisible(visible) { lifetime.show('tab', visible); if (visible) offering.look() },
  })

  const list = new AgentList({ host, onVisible: (visible) => lifetime.show('list', visible) })

  context.subscriptions.push(
    lifetime, tab, list,
    vscode.commands.registerCommand(`${APP_ID}.open`, () => tab.open()),
    vscode.commands.registerCommand(OPEN_RUN, (runId: unknown) => { if (typeof runId === 'string') tab.open(runId) }),
    vscode.commands.registerCommand(`${APP_ID}.retry`, () => host.retry()),
    vscode.window.registerWebviewPanelSerializer(TAB_TYPE, tab),
  )
}

/** VS Code waits for this before it closes the window, or turns the extension off. */
export const deactivate = (): Promise<unknown> | undefined => addon?.finish()
