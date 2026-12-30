// Loaded with `-r`, before the app itself. Lets a test guide an app that it started without Playwright, through files in the folder ALONE.
const { app } = require('electron')
const { appendFileSync, existsSync, rmSync, writeFileSync } = require('node:fs')
const files = require('node:fs/promises'), { join } = require('node:path')
const { rename } = files, file = (name) => join(process.env.ALONE, name)
// An error in here would open a window that nobody closes.
const safely = (work) => () => { try { work() } catch { /* The test is over, and its folder is gone. */ } }

/** All processes of the app, by the name of the engine or what else they are for. */
function list() { writeFileSync(file('processes'), JSON.stringify(app.getAppMetrics().map(({ pid, name, type }) => ({ pid, what: name === 'dashboard-engine' ? name : type })))) }

/** What each file makes the app do. It is deleted when that begins. */
const commands = {
  list,
  quit() { list(); app.quit() },
  // What macOS says when somebody opens an app that is running.
  open() { app.emit('activate') },
}
setInterval(safely(() => { for (const [name, act] of Object.entries(commands)) if (existsSync(file(name))) { rmSync(file(name)); act() } }), 20)
app.on('browser-window-created', safely(() => appendFileSync(file('windows'), `${process.pid}\n`)))

// Like a slow disk: no new file gets its name before the test says so.
const free = new Promise((resolve) => { const look = setInterval(() => { if (existsSync(file('go'))) { clearInterval(look); resolve() } }, 20) })
files.rename = async (...names) => { await free; return rename(...names) }
require('node:module').syncBuiltinESMExports()
