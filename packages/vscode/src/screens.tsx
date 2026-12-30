// The page in the tab: the same screens as in the desktop app, connected to VS Code.
import './screens.css'
import { createRoot } from 'react-dom/client'
import { makeBridge } from '@subherd/host/make-bridge'
import { contributes, version } from '../package.json'
import { App, type Memory } from '../../ui/src/App.js'
import type { Bridge } from '../../ui/src/bridge.js'
import { ErrorScreen } from '../../ui/src/ErrorScreen.js'
import type { FromPage, ToPage } from './messages.js'
import { PageLink } from './page-link.js'

declare function acquireVsCodeApi(): { postMessage(message: FromPage): void; getState(): ReturnType<Memory['read']> | undefined; setState(state: Parameters<Memory['write']>[0]): void }
const code = acquireVsCodeApi()

const link = new PageLink((message) => code.postMessage(message))
window.addEventListener('message', ({ data }: MessageEvent<ToPage>) => link.hear(data))

const root = document.getElementById('root')!
const [open] = contributes.commands
const bridge: Bridge = {
  ...makeBridge({
    platform: 'vscode',
    version,
    addonCommand: root.dataset.addonCommand ?? '',
    removeCommand: root.dataset.removeCommand ?? '',
    typeIn: root.dataset.typeIn ?? 'a terminal',
    call: (method, args) => link.call(method, args),
    onShown: (listener) => link.onShown(listener),
    retry: () => code.postMessage({ type: 'retry' }),
  }),
  onOpenRun: (listener) => link.onOpenRun(listener),
  onAddonProblem: (listener) => link.onAddonProblem(listener),
  lost: `VS Code's extensions stopped answering, so the dashboard is not up to date. The command "${open!.category}: ${open!.title}" brings it back.`,
}
const memory: Memory = { read: () => code.getState() ?? {}, write: (v) => code.setState(v) }

createRoot(root).render(<ErrorScreen><App bridge={bridge} memory={memory} /></ErrorScreen>)
code.postMessage({ type: 'ready' })
