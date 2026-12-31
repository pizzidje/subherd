// Tries an installed desktop app as a stranger would have it: node scripts/try-installed.mjs <program>
// The program is Subherd.app/Contents/MacOS/Subherd on a Mac, Subherd.exe on Windows and /opt/Subherd/subherd-desktop on Linux. All agents are
// made up, and the app keeps its data in a temporary folder. On a Mac nobody sees its window. Ends with 1 when something isn't right.
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { homedir, tmpdir, userInfo } from 'node:os'
import { basename, join, relative, sep } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { thenCleanUp, within } from './clean-up.mjs'

const NAME = 'subherd', LONGEST_WAIT_FOR_AN_AGENT = 1_000
/** How Chromium calls the process that runs the engine. */
const ENGINE = 'node.mojom.NodeService'

const listOf = (json) => (json.trim() ? [JSON.parse(json)].flat() : [])

/** All processes, from what `ps -o pid=,ppid=,command=` or PowerShell says. */
export function readProcesses(text, system) {
  if (system === 'win32') return listOf(text).map((p) => ({ pid: p.ProcessId, parent: p.ParentProcessId, command: p.CommandLine ?? '' }))
  return [...text.matchAll(/^\s*(\d+)\s+(\d+)\s+(.*)$/gm)].map(([, pid, parent, command]) => ({ pid: Number(pid), parent: Number(parent), command }))
}

/** One process with all that it started. */
export function withChildren(all, pid) {
  const found = new Set(all.filter((p) => p.pid === pid))
  for (const p of found) for (const child of all) if (child.parent === p.pid) found.add(child)
  return [...found]
}

/** Who talks to whom, from what `lsof -F`, `ss` or PowerShell says. `to` is empty when somebody only listens. */
export function readConnections(text, system) {
  if (system === 'win32') {
    const place = (address, port) => `${address.includes(':') ? `[${address}]` : address}:${port}`
    return listOf(text).map((c) => ({ pid: c.OwningProcess, from: place(c.LocalAddress, c.LocalPort), to: c.RemotePort ? place(c.RemoteAddress, c.RemotePort) : '' }))
  }
  if (system === 'darwin') {
    let pid = 0
    return text.split('\n').flatMap((line) => {
      if (line[0] === 'p') pid = Number(line.slice(1))
      const [from, to = ''] = line.slice(1).split('->')
      return line[0] === 'n' ? [{ pid, from, to }] : []
    })
  }
  return text.split('\n').flatMap((line) => {
    const [, , , , from, to] = line.trim().split(/\s+/)
    return [...line.matchAll(/pid=(\d+)/g)].map(([, pid]) => ({ pid: Number(pid), from, to: to.endsWith(':*') ? '' : to }))
  })
}

const isInside = (place) => /^(127\.\d+\.\d+\.\d+|\[::1\]|\[::ffff:127\.\d+\.\d+\.\d+\]):/.test(place)
/** True for a connection to another computer, and for a port that another computer could reach. */
export const reachesOut = ({ from, to }) => !isInside(from) || (to !== '' && !isInside(to))

/** What leaves the computer. With the number of a port that is known to be open, a list without it counts as no list at all. */
export function connectionProblems(connections, known) {
  const knows = known === undefined || connections.some((c) => c.from.endsWith(`:${known}`))
  return [...(knows ? [] : [`The list of connections lacks port ${known}, which is open, so it proves nothing.`]), ...connections.filter(reachesOut).map((c) => `${c.from} to ${c.to || 'anybody'}`)]
}

/** Whether the page is locked up. On Linux the system itself says so; elsewhere only the way it was started. */
export function sandboxProblems(processes, system, statusOf = (pid) => readFileSync(`/proc/${pid}/status`, 'utf8')) {
  const pages = processes.filter((p) => p.command.includes('--type=renderer'))
  return [
    ...(pages.length ? [] : ['No page is running.']),
    ...processes.filter((p) => p.command.includes('--no-sandbox')).map((p) => `Process ${p.pid} runs with --no-sandbox.`),
    ...(system !== 'linux' ? [] : pages.flatMap(({ pid }) => {
      const status = statusOf(pid)
      return [
        ...(/^Seccomp:\s*2$/m.test(status) ? [] : [`The page in process ${pid} is not limited in what it may ask of the system.`]),
        ...(/^NSpid:\s*\d+\s+\d+/m.test(status) ? [] : [`The page in process ${pid} sees the other programs of the computer.`]),
      ]
    })),
  ]
}

/** All files in a folder with what is in them, to compare it later. */
export function filesIn(folder) {
  if (!existsSync(folder)) return {}
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort()
  return Object.fromEntries(files.map((file) => [relative(folder, file).split(sep).join('/'), createHash('sha256').update(readFileSync(file)).digest('hex')]))
}

/** Files and folders with this in their name, in these places and in the folders there. */
export function namesWith(part, places) {
  const list = (folder) => { try { return readdirSync(folder, { withFileTypes: true }) } catch { return [] } }
  const has = (e) => e.name.toLowerCase().includes(part)
  return places.flatMap((place) => list(place).flatMap((e) => (has(e) ? [join(place, e.name)] : e.isDirectory() ? list(join(place, e.name)).filter(has).map((f) => join(place, e.name, f.name)) : []))).sort()
}

/** Other Subherds than the tried one, from the programs that run and from the folders where people put apps. Theirs could be the settings that this run finds. */
export function otherApps(running, program, folders) {
  const NAMED = 'Subherd.app', inside = join(NAMED, 'Contents', 'MacOS', 'Subherd'), appOf = (path) => path.slice(0, path.length - inside.length + NAMED.length).normalize()
  return [...new Set([...running.filter((path) => path.endsWith(sep + inside)).map(appOf), ...folders.map((folder) => join(folder, NAMED)).filter(existsSync).map((path) => path.normalize())])].filter((app) => app !== appOf(program))
}

/** The home folder, and the one of the account when HOME names another one: macOS writes there all the same. */
export const homes = () => { try { return [...new Set([homedir(), userInfo().homedir])] } catch { return [homedir()] } }

/**
 * What is wrong with the add-on's program, which `/subherd:open` runs. No window may open here, so it has to show a command in its place,
 * and that has to list this agent. `type` runs the command as a user would.
 */
export async function openProblems(addon, { folders, agent, type }) {
  let said
  try { said = await ask(process.execPath, [join(addon, 'open.mjs')], { env: { ...process.env, ...folders, SUBHERD_BACKGROUND: '1' } }) } catch (error) { return [error.message.split('\n')[0]] }
  const [sentence, ...command] = said.trimEnd().split(/\r?\n/)
  if (command.length !== 1) return [`It said: ${sentence}`]
  const { code, out } = await type(command[0])
  return code === 0 && out.includes(agent) ? [] : [`Its program does not list ${agent}. It ended with ${code}.`]
}

/** Where programs keep something of a user, apart from the data folder of the app. A new report of a crash counts too: the app must not crash. */
const PLACES = { darwin: ['Library', join('Library', 'Logs', 'DiagnosticReports'), join('Library', 'Application Support', 'CrashReporter')], win32: [join('AppData', 'Roaming'), join('AppData', 'Local')], linux: ['.config', '.cache', join('.local', 'share'), join('.local', 'state')] }

/** What a program says. `emptyCode` is the one it ends with, without a word of trouble, when some of what it looked for isn't there. */
export const ask = (program, args, { emptyCode = 0, env = process.env } = {}) => new Promise((done, fail) => {
  execFile(program, args, { encoding: 'utf8', maxBuffer: 1e8, env }, (error, stdout, stderr) => {
    if (!error || (error.code === emptyCode && !stderr.trim())) done(stdout)
    else fail(new Error(typeof error.code === 'number' ? `${program} ended with ${error.code}: ${stderr.trim() || 'no reason given'}` : error.message))
  })
})
/** The program files of everything that runs on a Mac. Without this language `ps` writes é as M-CM-), and no path with an accent is found again. */
export const programsRunning = async () => (await ask('ps', ['-axww', '-o', 'comm='], { env: { ...process.env, LC_ALL: 'en_US.UTF-8' } })).split('\n').map((line) => line.trim())
const askWindows = (what) => ask('powershell.exe', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; ${what} | ConvertTo-Json -Compress`])
const { platform: system } = process

const processesOf = async (pid) => withChildren(readProcesses(await (system === 'win32'
  ? askWindows('Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine')
  : ask('ps', ['-axww', '-o', 'pid=,ppid=,command='])), system), pid)
export async function connectionsOf(pids) {
  const text = system === 'darwin' ? await ask('lsof', ['-nP', '-a', '-i', '-p', pids.join(','), '-FPn'], { emptyCode: 1 }) : system === 'linux' ? await ask('ss', ['-Htunap'])
    : await askWindows('@(Get-NetTCPConnection | Select-Object OwningProcess,LocalAddress,LocalPort,RemoteAddress,RemotePort) + @(Get-NetUDPEndpoint | Select-Object OwningProcess,LocalAddress,LocalPort)')
  return readConnections(text, system).filter((c) => pids.includes(c.pid))
}
const isRunning = (pid) => { try { return process.kill(pid, 0) } catch (error) { return error.code === 'EPERM' } }
async function until(seconds, what, isSo) {
  for (const end = Date.now() + seconds * 1_000; Date.now() < end; await wait(20)) { const found = await isSo(); if (found) return found }
  throw new Error(`Waited ${seconds} seconds for ${what}`)
}

/** The made-up Claude folder and the stand-ins for the `claude` command that the tests use too. */
async function standIns() {
  const { build } = await import('esbuild'), here = join(import.meta.dirname, '../packages')
  const contents = "export * from './engine/test/fake-claude.ts'\nexport * from './host/test/fake-command.ts'"
  const { outputFiles } = await build({ stdin: { contents, resolveDir: here, loader: 'ts' }, bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'warning' })
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)
}

async function tryIt(program) {
  const { chromium } = await import('playwright')
  const { FakeClaude, user, claudeWithPlugins, type, typeAsShown, TROUBLE } = await standIns()
  // The second folder gets the same files, and the app doesn't know it. In the end both must be the same.
  const fake = new FakeClaude(), twin = new FakeClaude(), both = (write) => { write(fake); write(twin) }, dataDir = join(fake.root, TROUBLE)
  const places = homes().flatMap((home) => PLACES[system].map((place) => join(home, place))), leftBefore = namesWith(NAME, places)
  if (leftBefore.length) console.log(`There before this run, so not counted: ${leftBefore.join(', ')}`)
  const folders = { CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: dataDir, CLAUDE_CODE_PLUGIN_CACHE_DIR: join(fake.claudeDir, 'plugins') }
  /** Every process that belonged to the app at any time. */
  const seen = new Set(), started = [], others = new Set()
  const lookForOthers = async () => {
    if (system !== 'darwin') return
    for (const app of otherApps(await programsRunning(), program, ['/Applications', join(homedir(), 'Applications')])) others.add(app)
  }
  let failures = 0
  const check = async (what, work) => {
    try { const more = await work(); console.log(`ok      ${what}${more ? `: ${more}` : ''}`) } catch (error) { failures++; console.log(`FAILED  ${what}: ${error.message.split('\n')[0]}`) }
  }
  const must = (isSo, problem) => { if (!isSo) throw new Error(problem) }

  function start(args, more = {}) {
    const env = { ...process.env, ...folders, SUBHERD_BACKGROUND: 'hidden', ...more }
    const child = spawn(program, args, { env, stdio: ['ignore', 'ignore', 'pipe'] }), at = performance.now(); started.push(child)
    let said = ''; child.stderr.on('data', (bytes) => { said += bytes }); child.on('error', (error) => { said += error.message })
    return { child, at, said: () => said, gone: new Promise((done) => { child.on('exit', (code, signal) => done(signal ?? code)) }) }
  }
  const look = async (app) => { const all = await processesOf(app.child.pid); must(all.length, 'The app is not in the list of processes.'); for (const { pid } of all) seen.add(pid); await lookForOthers(); return all }
  const staysInside = async (app, known) => { const all = await connectionsOf((await look(app)).map((p) => p.pid)), problems = connectionProblems(all, known); must(!problems.length, problems.join(' ')); return all }
  const nothingRuns = () => until(5, 'all processes of the app to end', () => ![...seen].some(isRunning))

  async function end() {
    for (const child of started) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    if (seen.size) await nothingRuns().catch(() => { for (const pid of seen) if (isRunning(pid)) console.log(`Process ${pid} of the app is still running.`) })
  }
  const removeNow = () => { for (const { root } of [fake, twin]) rmSync(root, { recursive: true, force: true, maxRetries: 5 }) }
  // Somebody who never used Claude Code has no such folder.
  both((f) => rmSync(f.claudeDir, { recursive: true }))

  await thenCleanUp(async () => {
    const app = start(['--remote-debugging-port=0']), portFile = join(dataDir, 'desktop', 'DevToolsActivePort')
    const address = await until(30, 'the app to start', () => {
      if (app.child.exitCode !== null || app.child.signalCode !== null) throw new Error(`The app ended at once. It said:\n${app.said()}`)
      if (!existsSync(portFile)) return /ws:\/\/\S+/.exec(app.said())?.[0]
      const [port, path] = readFileSync(portFile, 'utf8').split('\n'); return path && `ws://127.0.0.1:${port}${path}`
    })
    const browser = await chromium.connectOverCDP(address), page = await until(10, 'the page', () => browser.contexts()[0]?.pages().find((p) => p.url().startsWith('app://')))
    page.setDefaultTimeout(10_000)
    const sees = (text) => page.getByText(text).first().waitFor()
    const newAgent = async (id) => {
      const from = performance.now()
      both((f) => { mkdirSync(f.subagents, { recursive: true }); f.meta(id, { agentType: `agent-${id}` }) }); const row = user('go'); both((f) => f.add(f.log(id), row))
      await page.waitForFunction((name) => [...document.querySelectorAll('.name')].some((n) => n.textContent === name), `agent-${id}`, { polling: 20 })
      return Math.round(performance.now() - from)
    }
    const soon = (took) => { const longest = Math.max(...took); must(longest < LONGEST_WAIT_FOR_AN_AGENT, `it took ${longest} ms`); return `${took.join(', ')} ms` }

    await check('it starts, and without a Claude folder it says what to do', async () => { await sees('No subagents running. Start one in Claude Code and it appears here.'); return `${Math.round(performance.now() - app.at)} ms after the start` })
    await check('the first agent ever appears', async () => `${await newAgent('first')} ms`)
    await check('a new agent appears within a second', async () => { const took = []; for (let i = 0; i < 5; i++) took.push(await newAgent(`new${i}`)); return soon(took) })
    await check('the sandbox is on', async () => { const problems = sandboxProblems(await look(app), system); must(!problems.length, problems.join(' ')) })
    await check('the page is cut off from the computer and the internet', async () => {
      const found = await page.evaluate(async () => [typeof globalThis.require, typeof globalThis.process, await fetch('https://example.com').then(() => 'reached', () => 'refused')])
      must(found.join() === 'undefined,undefined,refused', found.join())
    })
    await check('the engine comes back after a crash', async () => {
      const engine = (await look(app)).find((p) => p.command.includes(ENGINE)); must(engine, 'There is no process of the engine.')
      process.kill(engine.pid, 'SIGKILL'); await sees('Reconnecting'); await page.getByText('Reconnecting').waitFor({ state: 'detached' })
      const next = (await look(app)).find((p) => p.command.includes(ENGINE)); must(next && next.pid !== engine.pid, 'No new process of the engine.'); return `then ${soon([await newAgent('after')])}`
    })
    await check('the add-on is offered from the data folder, and another program can install and use it', async () => {
      const command = await page.evaluate(() => window.dashboard.addonCommand), place = join(dataDir, 'addon')
      must(command.includes('claude plugin marketplace add') && !command.includes('npm') && !command.includes('app.asar'), command)
      const claude = claudeWithPlugins(mkdtempSync(join(fake.root, 'plugins-'))); await until(5, 'the add-on in the data folder', () => existsSync(join(place, '.claude-plugin', 'plugin.json')))
      must((await typeAsShown(command, claude.bin)).code === 0, 'The command failed.'); must(claude.state().sources[NAME] === place, `It was installed from ${claude.state().sources[NAME]}.`)
      must((await type('claude start-agent', claude.bin)).out.includes('[[plan]]'), 'A new agent is told nothing.')
    })
    await check('/subherd:open works from the copy that Claude Code makes of the add-on', async () => {
      // Its own folder, so that nothing beside the add-on can help.
      const copy = join(mkdtempSync(join(fake.root, 'cache-')), 'subherd'); await cp(join(dataDir, 'addon'), copy, { recursive: true })
      const problems = await openProblems(copy, { folders, agent: 'agent-first', type: (command) => typeAsShown(command, mkdtempSync(join(fake.root, 'bin-'))) }); must(!problems.length, problems.join(' '))
    })
    await check('no connection leaves the computer', async () => { await staysInside(app, new URL(address).port); return 'and the list that says so holds the one port that is open for this test' })
    await check('closing the window ends the app and all its processes', async () => {
      void page.close().catch(() => {}); const code = await within(10, 'the app to end', app.gone); must(code === 0, `It ended with ${code}.`); await nothingRuns()
    })

    await check('started as people start it, it opens no port, and nobody can turn it into Node or look inside', async () => {
      const plain = start(['--inspect=0'], { ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--inspect=0' })
      await until(20, 'the engine', async () => (await look(plain)).some((p) => p.command.includes(ENGINE))); await wait(1_500)
      const open = await staysInside(plain); must(!open.length, open.map((c) => c.from).join(', ')); must(!/Debugger listening/.test(plain.said()), 'It can be debugged.')
      if (system === 'win32') await ask('taskkill', ['/pid', String(plain.child.pid)]); else plain.child.kill('SIGTERM')
      await within(10, 'the app to end', plain.gone); await nothingRuns()
    })
    await check("it refuses Claude Code's own folder as its data folder", async () => {
      const refused = start([], { SUBHERD_HOME: fake.claudeDir }), code = await within(20, 'the app to end', refused.gone)
      must(code === 1, `It ended with ${code}.`); must(refused.said().includes("its data folder is Claude Code's own folder"), 'It does not say why.')
    })
    await check('nothing in the Claude folder changed', () => { const [there, expected] = [fake, twin].map((f) => JSON.stringify(filesIn(f.claudeDir))); must(there === expected, 'It is not as it was written.'); return `${Object.keys(filesIn(fake.claudeDir)).length} files` })
    await check('only the data folder is left', async () => {
      // macOS writes the settings of an app some seconds after it ended, and into the real Library even when HOME and CFFIXED_USER_HOME name another folder.
      if (system === 'darwin') await wait(5_000)
      const left = namesWith(NAME, places).filter((path) => !leftBefore.includes(path)), odd = left.filter((path) => !isPreferences(path)); must(!odd.length, odd.join(', ')); must(existsSync(join(dataDir, 'desktop')), 'The data is not where it should be.')
      const names = left.map((path) => relative(homeOf(path), path)).join(', '); await lookForOthers()
      if (left.length && others.size) return `apart from ${names}, which stays: it could belong to ${[...others].join(', ')}`
      if (left.length) {
        // The service that keeps them writes a deleted file again, unless it is told. Then it leaves an empty one.
        for (const path of left) await ask('/usr/bin/defaults', ['delete', basename(path, '.plist')])
        await wait(3_000); for (const path of left) rmSync(path, { force: true })
        await wait(5_000); const again = left.filter((path) => existsSync(path)); must(!again.length, `${again.join(', ')} came back.`)
      }
      return left.length ? `apart from ${names}, which macOS makes for every app. Removed` : ''
    })
    console.log(failures ? `${failures} of the checks failed.` : 'The app works.')
    process.exitCode = failures ? 1 : 0
  }, { end, removeNow })
}
const homeOf = (path) => homes().find((home) => path.startsWith(home + sep))
const isPreferences = (path) => system === 'darwin' && path.startsWith(join(homeOf(path), 'Library', 'Preferences') + sep) && path.endsWith(`.${NAME}.plist`)

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const program = process.argv[2]
  const problem = !program ? 'Usage: node scripts/try-installed.mjs <program>' : existsSync(program) ? undefined : `There is no program at ${program}.`
  if (problem) { console.error(problem); process.exitCode = 1 } else await tryIt(realpathSync(program)).catch((error) => { console.error(error.message.trim()); process.exitCode = 1 })
}
