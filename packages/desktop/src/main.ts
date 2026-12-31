import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, utilityProcess, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { APP_NAME, defaultDataDir, whyRefused } from '@subherd/engine'
import { addonCommands } from '@subherd/host/addon'
import { keepOffering } from '@subherd/host/addon-offer'
import { EngineHost, type Child } from '@subherd/host/engine-host'
import { readCall, toArgument } from '@subherd/host/protocol'
import { outsideArchive } from './packed.js'
import { goUnseen, howToShow } from './unseen.js'

const ORIGIN = 'app://dashboard'
const SCREENS = join(import.meta.dirname, 'ui')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' }
const RULES = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

/** The page may put text on the clipboard, for the Copy button. Everything else is refused, reading it included. */
const isAllowed = (permission: string) => permission === 'clipboard-sanitized-write'

const dataDir = defaultDataDir(), { platform } = process
/** Electron writes there soon after the start, so this comes first. */
const refused = whyRefused(dataDir)
const commands = toArgument(addonCommands(dataDir, platform))

/** Tests must not take over the screen. */
const shown = howToShow(process.env, platform), background = shown !== 'seen', hide = shown === 'unseen' ? goUnseen(app) : undefined

let window: BrowserWindow | undefined
/** While it quits, the app first waits for the add-on. After that nothing holds it back. */
let leaving: 'waits' | 'now' | undefined
/** Somebody opened the app during that wait. */
let isWanted = false
/** Why there is no add-on to install. */
let addonProblem: string | undefined
const addon = keepOffering({ source: outsideArchive(join(import.meta.dirname, 'addon')), dataDir, platform, again: 'Come back to this window later to try again.' }, (problem) => {
  addonProblem = problem
  window?.webContents.send('addon-problem', problem)
})

app.setName(APP_NAME)
if (refused === undefined) app.setPath('userData', join(dataDir, 'desktop'))
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')
// No name and no address leads anywhere, for all of Chromium: what Electron fetches by itself doesn't ask the rules for the page.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
app.enableSandbox()
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

async function serve(request: Request): Promise<Response> {
  const { origin, host, pathname } = new URL(request.url)
  let path: string
  try { path = resolve(SCREENS, `.${decodeURIComponent(pathname === '/' ? '/index.html' : pathname)}`) } catch { return new Response(null, { status: 404 }) }
  const type = TYPES[extname(path)]
  if ((origin !== ORIGIN && host !== 'dashboard') || !path.startsWith(SCREENS + sep) || !type) return new Response(null, { status: 404 })
  try {
    return new Response(await readFile(path), { headers: { 'content-type': type, 'content-security-policy': RULES, 'x-content-type-options': 'nosniff' } })
  } catch { return new Response(null, { status: 404 }) }
}

function openWindow(): void {
  window = new BrowserWindow({
    // Five cards fit in a row beside the panel, also with a scrollbar that is always there.
    width: 1300, height: 800, useContentSize: true, minWidth: 760, minHeight: 520, backgroundColor: '#000000', show: false, title: APP_NAME,
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const } : { autoHideMenuBar: true }),
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, webviewTag: false, additionalArguments: [commands] },
  })
  hide?.(window)
  window.once('ready-to-show', () => (background ? window?.showInactive() : window?.show()))
  window.on('show', sendShown)
  window.on('restore', sendShown)
  window.on('focus', () => addon.look())
  window.on('closed', () => { window = undefined })
  void window.loadURL(`${ORIGIN}/`)
}

/** Nothing is sent while the window can't be seen; it catches up when it is shown again. */
function sendShown(): void {
  if (window && window.isVisible() && !window.isMinimized()) window.webContents.send('shown', host.shown)
}

function startEngine(): Child {
  const child = utilityProcess.fork(join(import.meta.dirname, 'engine-process.js'), [], { serviceName: 'dashboard-engine', stdio: 'ignore' })
  return {
    send: (message) => child.postMessage(message),
    onMessage: (listener) => { child.on('message', listener) },
    onExit: (listener) => { child.on('exit', listener) },
    kill: () => { child.kill() },
  }
}

const host = new EngineHost({ start: startEngine, onShown: sendShown })
const isOurs = (e: IpcMainEvent | IpcMainInvokeEvent) => e.senderFrame !== null && new URL(e.senderFrame.url).host === 'dashboard' && e.senderFrame.url.startsWith('app:')

function setUp(): void {
  protocol.handle('app', serve)
  // `spellcheck: false` of a window is not enough: on Linux, Electron would still fetch lists of words from Google at the first start.
  session.defaultSession.setSpellCheckerEnabled(false)
  if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages([])
  session.defaultSession.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: !/^(app|devtools|data):/.test(url) }))
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => done(isAllowed(permission)))
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => isAllowed(permission))
  ipcMain.on('shown', (e) => { if (isOurs(e)) e.reply('shown', host.shown) })
  ipcMain.on('addon-problem', (e) => { if (isOurs(e)) e.reply('addon-problem', addonProblem) })
  ipcMain.on('retry', (e) => { if (isOurs(e)) host.retry() })
  ipcMain.handle('call', (e, method: unknown, args: unknown) => {
    const call = isOurs(e) ? readCall(method, args) : null
    if (!call) throw new Error('Refused')
    return host.call(call)
  })
  // Electron's own menu has links to the internet.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]))
}

app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (e) => e.preventDefault())
  contents.on('will-attach-webview', (e) => e.preventDefault())
})
const cameBack = () => { if (leaving) isWanted = true }
// Opening an app that runs starts it a second time, but not on a Mac: there the first one only hears of it.
app.on('activate', cameBack)
app.on('second-instance', () => {
  cameBack()
  if (window?.isMinimized()) window.restore()
  window?.focus()
})
app.on('window-all-closed', () => app.quit())
app.on('will-quit', (e) => {
  host.stop()
  if (leaving === 'now') return
  // The window is gone by now, so nobody sees the wait. Quitting again doesn't make it shorter.
  if (leaving) return e.preventDefault()
  const finished = addon.finish()
  if (!finished) return
  e.preventDefault()
  leaving = 'waits'
  void finished.then((inTime) => {
    leaving = 'now'
    // It starts once this process has ended, however that happens.
    if (isWanted) app.relaunch()
    if (inTime) return app.quit()
    // Node would wait for a read that never ends, also in `app.exit()`. The engine was stopped above, and the rest of Electron ends with this process.
    process.kill(process.pid, 'SIGKILL')
  })
})

if (refused !== undefined) {
  console.error(refused)
  if (!background) dialog.showErrorBox(APP_NAME, refused)
  app.exit(1)
} else if (app.requestSingleInstanceLock()) {
  void app.whenReady().then(() => { setUp(); openWindow(); host.start(); addon.look() })
} else app.quit()
