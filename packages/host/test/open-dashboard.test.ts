import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { everythingIn, expectMode } from '../../engine/test/helpers.js'
import { openDashboard, openScript, typedCommand } from '../src/open-dashboard.js'
import { isWindows, ODD, run, type, typeInPowerShell } from './fake-command.js'

// The home folder of whoever runs the tests is out of reach, also for code that is broken.
vi.mock('node:os', async (original) => { const os = await original<typeof import('node:os')>(), homedir = () => join(os.tmpdir(), 'subherd-tests-nobody'); return { ...os, homedir, default: { ...os, homedir } } })

let dir: string, main: string, seen: string, opened: string[]
beforeEach(() => {
  // As odd as a user's name can make it, also in letters that are not English. Node itself runs no module from a folder with a backslash in its name.
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'open-'))); main = join(dir, 'José María', ODD.replace('\\', ''), 'app', 'main.js'); seen = join(dir, 'seen.json'); opened = []; mkdirSync(dirname(main), { recursive: true })
  writeFileSync(join(main, '../package.json'), '{"type":"module"}')
  writeFileSync(main, `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(seen)}, JSON.stringify({ claude: process.env.CLAUDE_CONFIG_DIR ?? null, home: process.env.SUBHERD_HOME ?? null, plugins: process.env.CLAUDE_CODE_PLUGIN_CACHE_DIR ?? null, args: process.argv.slice(2), cwd: process.cwd() }))\n`)
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
const app = () => { const text = readFileSync(seen, 'utf8'); rmSync(seen); return JSON.parse(text) as { claude: string | null; home: string | null; plugins: string | null; args: string[]; cwd: string } }
const odd = (name: string) => join(dir, ODD, name)
/** Never the system's own opener. */
const open = (worked = true) => async (script: string) => { opened.push(script); return worked }
const SCREEN = { DISPLAY: ':0' }
/** No name on Windows has a double quote, so what stands for Windows on another system has none either. */
const go = (env: NodeJS.ProcessEnv = {}, more: Partial<Parameters<typeof openDashboard>[0]> = {}) => openDashboard({ env: { ...SCREEN, SUBHERD_HOME: more?.platform === 'win32' ? odd('data').replaceAll('"', '') : odd('data'), ...env }, main: more?.platform === 'win32' ? main.replaceAll('"', '') : main, open: open(), cwd: dir, home: join(dir, 'home'), ...more })
const runScript = (script: string, env: Record<string, string> = {}) => (isWindows ? run('cmd.exe', ['/d', '/s', '/c', `""${script}""`], dir, { env }) : run('/bin/sh', [script], dir, { env }))
const typed = (said: string) => said.split('\n').slice(1).join('\n')

test('opens a window with a script that starts the app on the log folder of the session, and says so in one sentence', async () => {
  expect(await go({ CLAUDE_CONFIG_DIR: odd('claude') })).toBe('Subherd opened in a new terminal window.'); expect(opened).toHaveLength(1)
  // The new window has names of its own, which may be others.
  await runScript(opened[0]!, WRONG); expect(app()).toMatchObject({ claude: odd('claude'), home: odd('data'), args: [] })
})
const WRONG = { CLAUDE_CONFIG_DIR: 'wrong', SUBHERD_HOME: 'wrong', CLAUDE_CODE_PLUGIN_CACHE_DIR: 'wrong' }
test.each([undefined, ''])('names that are not set (%j) are passed on as what the session uses, because the profile of a new window can set others', async (none) => {
  const usual = { claude: join(dir, 'home', '.claude'), home: join(dir, 'home', '.subherd'), plugins: join(dir, 'home', '.claude', 'plugins') }, unset = { CLAUDE_CONFIG_DIR: none, SUBHERD_HOME: none, CLAUDE_CODE_PLUGIN_CACHE_DIR: none }
  await go(unset); expect(dirname(opened[0]!)).toBe(join(dir, 'home', '.subherd', 'open')); await runScript(opened[0]!, WRONG); expect(app()).toMatchObject(usual)
  const said = await go(unset, { open: open(false) }); expect((await (isWindows ? typeInPowerShell : type)(typed(said), dir)).code).toBe(0); expect(app()).toMatchObject(usual)
}, 30_000)
test('the folder for plugins goes along: beside the logs, or where the session has it', async () => {
  await go({ CLAUDE_CONFIG_DIR: odd('claude') }); await runScript(opened[0]!, WRONG); expect(app().plugins).toBe(join(odd('claude'), 'plugins'))
  await go({ CLAUDE_CODE_PLUGIN_CACHE_DIR: odd('plugins') }); await runScript(opened[1]!, WRONG); expect(app().plugins).toBe(odd('plugins'))
})
test('folders that are named from the current one are named in full, because the window opens elsewhere', async () => {
  await go({ CLAUDE_CONFIG_DIR: 'my claude', SUBHERD_HOME: 'my data' }); await runScript(opened[0]!); expect(app()).toMatchObject({ claude: join(dir, 'my claude'), home: join(dir, 'my data') })
  expect(dirname(opened[0]!)).toBe(join(dir, 'my data', 'open'))
})
test('the script is in the data folder, for this user only, and the window does not stand in the project', async () => {
  await go(); expect(dirname(opened[0]!)).toBe(join(odd('data'), 'open')); if (!isWindows) expectMode(opened[0]!, 0o700); await runScript(opened[0]!, isWindows ? { USERPROFILE: tmpdir() } : { HOME: tmpdir() }); expect(app().cwd).not.toBe(dir)
})
test('a second call leaves the script of the first window as it was, also for another log folder', async () => {
  await go({ CLAUDE_CONFIG_DIR: odd('one') }); const first = readFileSync(opened[0]!, 'utf8'); await go({ CLAUDE_CONFIG_DIR: odd('one') }); await go({ CLAUDE_CONFIG_DIR: odd('two') })
  expect(opened[1]).toBe(opened[0]); expect(opened[2]).not.toBe(opened[0]); expect(readFileSync(opened[0]!, 'utf8')).toBe(first); expect(readdirSync(join(odd('data'), 'open'))).toHaveLength(2)
})
const NO_WINDOW: [string, NodeJS.ProcessEnv, NodeJS.Platform][] = [
  ['over SSH', { SSH_CONNECTION: '10.0.0.1 1 10.0.0.2 22' }, 'darwin'], ['over SSH with a terminal', { SSH_TTY: '/dev/pts/1' }, 'linux'], ['over SSH on Windows', { SSH_CLIENT: '10.0.0.1 1 22' }, 'win32'],
  ['on Linux without a screen', { DISPLAY: undefined }, 'linux'], ['in tests', { SUBHERD_BACKGROUND: '1' }, 'darwin'],
]
test.each(NO_WINDOW)('%s no window is tried, and the command is printed', async (_, env, platform) => {
  const said = await go(env, { platform }); expect(opened).toEqual([]); expect(said.split('\n')).toHaveLength(2); expect(said).toMatch(/^Subherd can't open a window here, so type this in (a terminal|PowerShell) on this computer:\n\S/)
})
test('Wayland is a screen too', async () => { await go({ DISPLAY: undefined, WAYLAND_DISPLAY: 'wayland-0' }, { platform: 'linux' }); expect(opened).toHaveLength(1) })
test('the command that is printed works as it is, whatever the folders are called', async () => {
  const said = await go({ CLAUDE_CONFIG_DIR: odd('claude') }, { open: open(false) }); expect(opened).toHaveLength(1); expect(said).toContain("can't open a window")
  expect((await (isWindows ? typeInPowerShell : type)(typed(said), dir)).code).toBe(0); expect(app()).toMatchObject({ claude: odd('claude'), home: odd('data') })
}, 30_000)
test.runIf(isWindows)('on Windows it works in the Command Prompt too', async () => {
  const said = await go({ CLAUDE_CONFIG_DIR: odd('claude') }, { open: open(false) }); expect((await type(typed(said), dir)).code).toBe(0); expect(app()).toMatchObject({ claude: odd('claude'), home: odd('data') })
}, 30_000)
test('when the script cannot be saved, the command is printed and needs no script', async () => {
  writeFileSync(join(dir, 'full'), ''); const home = join(dir, 'full', 'data'), said = await go({ SUBHERD_HOME: home }); expect(opened).toEqual([]); expect(said).toContain("can't open a window")
  expect((await (isWindows ? typeInPowerShell : type)(typed(said), dir)).code).toBe(0); expect(app().home).toBe(home)
}, 30_000)
test('on Windows no sign in a folder name can end its place in the script or start a variable', () => {
  vi.stubEnv('SystemRoot', 'C:\\Windows'); onTestFinished(() => { vi.unstubAllEnvs() })
  const text = openScript({ platform: 'win32', folders: { CLAUDE_CONFIG_DIR: 'C:\\100% & %PATH%\\José' }, node: 'C:\\Program Files\\node.exe', main: 'C:\\a%b\\main.js' }), lines = text.split('\r\n')
  expect(lines).toContain('set "CLAUDE_CONFIG_DIR=C:\\100%% & %%PATH%%\\José"'); expect(lines).toContain('"C:\\Program Files\\node.exe" "C:\\a%%b\\main.js" & exit /b'); expect(lines.slice(0, 2)).toEqual(['@echo off', 'C:\\Windows\\System32\\chcp.com 65001 >nul'])
})
test('for Windows the printed command has no sign that PowerShell or the Command Prompt would read as more than text', () => {
  vi.stubEnv('SystemRoot', 'C:\\Windows'); onTestFinished(() => { vi.unstubAllEnvs() })
  const line = typedCommand({ platform: 'win32', folders: { CLAUDE_CONFIG_DIR: "C:\\José's $data" }, node: 'C:\\node.exe', main: 'C:\\100%\\main.js' })
  expect(line).toMatch(/^C:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe -NoProfile -Command "[^"]*"$/); expect(line).not.toMatch(/[$`%]/)
})
test('a window that ends with an error stays until it was read', () => { for (const platform of ['darwin', 'linux'] as const) expect(openScript({ platform, folders: {}, node: 'n', main: 'm' })).toContain('Press Enter to close.') })
const REFUSED = "Subherd can't open, because the path in "
test.each(['a\nb', 'a\rb', 'a\x1b[2Jb', 'a\tb', 'a\x7fb', 'a\u0085b', 'a\u2028b'])('a path with the control character in %j is in neither a script nor a command', async (name) => {
  for (const variable of ['CLAUDE_CONFIG_DIR', 'SUBHERD_HOME', 'CLAUDE_CODE_PLUGIN_CACHE_DIR']) for (const platform of ['darwin', 'linux', 'win32'] as const) for (const env of [{}, { SSH_TTY: 'x' }]) {
    expect(await go({ ...env, [variable]: join(dir, name) }, { platform })).toBe(`${REFUSED}${variable} has a sign in it that no command can pass on safely.`)
  }
  expect(opened).toEqual([]); expect(readdirSync(dir)).not.toContain('home')
})
test('on Windows a double quote is refused too, because it would end the quoted part. Elsewhere it is a sign like any other', async () => {
  const path = join(dir, 'x" & calc & "'); for (const env of [{}, { SSH_TTY: 'x' }]) expect(await go({ ...env, CLAUDE_CONFIG_DIR: path }, { platform: 'win32' })).toBe(`${REFUSED}CLAUDE_CONFIG_DIR has a sign in it that no command can pass on safely.`)
  expect(opened).toEqual([]); if (!isWindows) { await go({ CLAUDE_CONFIG_DIR: path }); await runScript(opened[0]!); expect(app().claude).toBe(path) }
})
test('a program or an app in such a folder is refused as well', async () => { for (const more of [{ node: '/a\nb/node' }, { main: '/a\nb/main.js' }]) expect(await go({}, more)).toBe("Subherd can't open, because the path of its own files or of Node has a sign in it that no command can pass on safely."); expect(opened).toEqual([]) })
describe.skipIf(isWindows)('no window runs a script from a folder that somebody else could change', () => {
  const place = () => join(dir, 'data'), scripts = () => join(place(), 'open'), printed = async (why: string, more = {}) => { const said = await go({ SUBHERD_HOME: place() }, more); expect(opened).toEqual([]); expect(said.split('\n')[0]).toBe(`Subherd can't open a window here, because ${why}, so type this in a terminal on this computer:`); expect((await type(typed(said), dir)).code).toBe(0); expect(app().home).toBe(place()) }
  test('one that others can write to', async () => { for (const mode of [0o777, 0o770]) { mkdirSync(scripts(), { recursive: true }); chmodSync(scripts(), mode); await printed(`others can write to the folder ${scripts()}`); expect(readdirSync(scripts())).toEqual([]) } })
  test('one that is a link', async () => { mkdirSync(place()); mkdirSync(join(dir, 'other')); symlinkSync(join(dir, 'other'), scripts()); await printed(`${scripts()} is a link and not a folder`); expect(readdirSync(join(dir, 'other'))).toEqual([]) })
  test('one of another user', () => printed(`the folder ${place()} belongs to another user`, { uid: process.getuid!() + 1 }))
  test('one in a data folder where others could put another in its place', async () => { mkdirSync(scripts(), { recursive: true }); chmodSync(place(), 0o777); await printed(`others can write to the folder ${place()}`) })
  test('a data folder that is a link to a folder of the user is fine', async () => { mkdirSync(join(dir, 'mine'), { mode: 0o755 }); symlinkSync(join(dir, 'mine'), place()); expect(await go({ SUBHERD_HOME: place() })).toBe('Subherd opened in a new terminal window.') })
})
test("Claude Code's own folder is no data folder: no window, no command, and nothing written", async () => {
  const claude = join(dir, 'claude'); mkdirSync(claude); writeFileSync(join(claude, 'settings.json'), '{}'); const before = everythingIn(claude)
  for (const folder of [claude, join(claude, 'x'), dir]) for (const env of [{}, { SSH_TTY: 'x' }]) expect(await go({ ...env, CLAUDE_CONFIG_DIR: claude, SUBHERD_HOME: folder })).toBe("Subherd can't start, because its data folder is Claude Code's own folder, or is in it or around it: set SUBHERD_HOME to another folder.")
  expect(opened).toEqual([]); expect(everythingIn(claude)).toEqual(before); expect(existsSync(join(dir, 'open'))).toBe(false)
})
test('nothing is written beside the app', async () => { const before = readdirSync(dir, { recursive: true }).length; await go({ SUBHERD_HOME: join(dir, 'only here') }); const now = (readdirSync(dir, { recursive: true }) as string[]); expect(now.filter((f) => f.startsWith('only here'))).toHaveLength(now.length - before); expect(existsSync(join(dir, 'only here', 'open', basename(opened[0]!)))).toBe(true) })
