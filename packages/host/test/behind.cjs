// Lets the windows of an Electron app open without being seen, and without taking the keyboard from what the user is doing.
// Everything in the page works as in front: it counts as visible, is drawn, and gets what a test types.
// On a Mac only: GitHub's computers, Windows and Linux test with real windows. TEST_WINDOWS=show does so here too, to look at a failure.
const wanted = process.platform === 'darwin' && !process.env.CI && process.env.TEST_WINDOWS !== 'show'

/** Runs in the app itself, so it can use nothing from here. Doing it again changes nothing. */
function goBehind({ app, BrowserWindow }) {
  if (app.isBehind) return
  // As a program without a face it can't come to the front. "accessory" is not enough: that one still takes the keyboard.
  app.setActivationPolicy('prohibited')
  app.focus = () => {}
  const windows = BrowserWindow.prototype, { showInactive } = windows
  windows.show = function () { showInactive.call(this) }
  windows.focus = function () { this.webContents.focus() }
  windows.moveTop = () => {}
  const hide = (window) => { window.setOpacity(0); window.setIgnoreMouseEvents(true) }
  BrowserWindow.getAllWindows().forEach(hide)
  app.on('browser-window-created', (_event, window) => hide(window))
  app.isBehind = true
}

/** Also runs in the app. Its icon in the Dock says whether macOS did as it was told. */
const isBehind = ({ app }) => app.isBehind === true && !app.dock.isVisible()

/**
 * Also runs in the app, once its windows should be there. macOS takes about 50 milliseconds to send it behind, and removes a window that is made meanwhile.
 * Such a window is never drawn, and its pages get no click.
 */
function bringBack({ BrowserWindow }) {
  for (const window of BrowserWindow.getAllWindows()) if (!window.isVisible()) window.showInactive()
}

module.exports = { wanted, goBehind, isBehind, bringBack }

// Loaded with `-r`, before the app itself.
if (process.versions.electron && process.type === 'browser') goBehind(require('electron'))
