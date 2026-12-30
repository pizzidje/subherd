import { execFileSync, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import type * as Electron from 'electron'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { APP_ID } from '../../engine/src/brand.js'

// The preview uses this too, so nothing here may need Vitest.

const source = join(import.meta.dirname, '..')
const { wanted, goBehind, isBehind, bringBack } = createRequire(import.meta.url)('../../host/test/behind.cjs') as { wanted: boolean; goBehind(electron: typeof Electron): void; isBehind(electron: typeof Electron): boolean; bringBack(electron: typeof Electron): void }
const isWindows = process.platform === 'win32'

/** The VS Code to test with. */
const INSTALLED: Partial<Record<NodeJS.Platform, string>> = {
  darwin: '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
  win32: join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
  linux: '/usr/share/code/code',
}

const executable = () => process.env.VSCODE_APP || INSTALLED[process.platform]!

/** Nothing of the VS Code, the terminal or the tests that started us, and a home of its own in `root`, where VS Code then also looks for its own settings. */
export function ownEnvironment(root: string): Record<string, string> {
  const home = join(root, 'home')
  const own = new RegExp(`^(VSCODE|ELECTRON|NODE|VITEST|CLAUDE|ANTHROPIC|TEST_|${APP_ID}|PATH$)`, 'i')
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !own.test(name))) as Record<string, string>
  return { ...env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), SUBHERD_HOME: join(home, `.${APP_ID}`), VSCODE_PORTABLE: root }
}

/** The script behind VS Code's `code` command. */
export function commandScript(program: string, platform: NodeJS.Platform = process.platform): string {
  const folder = dirname(program), script = (app: string) => join(app, 'resources', 'app', 'out', 'cli.js')
  const places = platform === 'darwin' ? [join(folder, '..', 'Resources', 'app', 'out', 'cli.js')]
    // Newer builds for Windows keep their files in a folder named after the build.
    : [script(folder), ...readdirSync(folder).map((name) => script(join(folder, name)))]
  const found = places.filter((place) => existsSync(place))
  if (!found.length) throw new Error(`The command line of VS Code was not found beside ${program}`)
  if (found.length === 1) return found[0]!
  // While an update waits, there are two. VS Code's own command names the one that fits Code.exe, and without it the newest counts.
  const command = join(folder, 'bin', 'code.cmd')
  const named = existsSync(command) ? /\.\.[\\/]([^\\/"]+)[\\/]resources[\\/]app[\\/]out[\\/]cli\.js/.exec(readFileSync(command, 'utf8'))?.[1] : undefined
  return found.find((place) => named && place === script(join(folder, named))) ?? found.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]!
}

/**
 * Installs a .vsix into `extensions`, as `code --install-extension` does, and gives the folder of the installed extension.
 * VS Code runs as Node for this, so it opens no window. Its questions to the internet go to a port that nothing listens on.
 */
export function installExtension(vsix: string, extensions: string, root: string): string {
  const user = join(root, 'user-data', 'User'), nowhere = 'http://127.0.0.1:9'
  for (const folder of [user, join(root, 'home'), extensions]) mkdirSync(folder, { recursive: true })
  writeFileSync(join(user, 'settings.json'), JSON.stringify({ ...SETTINGS, 'http.proxy': nowhere }))
  writeFileSync(join(root, 'argv.json'), '{}')
  const program = executable()
  execFileSync(program, [commandScript(program), '--install-extension', vsix, '--extensions-dir', extensions, '--user-data-dir', join(root, 'user-data')], {
    env: { ...ownEnvironment(root), ELECTRON_RUN_AS_NODE: '1', HTTP_PROXY: nowhere, HTTPS_PROXY: nowhere, PATH: SYSTEM_PATH.join(delimiter) }, stdio: 'pipe', timeout: 120_000,
  })
  const installed = readdirSync(extensions).filter((name) => name.startsWith(`${APP_ID}.${APP_ID}-`))
  if (installed.length !== 1) throw new Error(`VS Code installed ${installed.length} copies of the extension`)
  return join(extensions, installed[0]!)
}

/** Nothing that asks, signs in, updates or opens by itself. Only values that VS Code still knows: soon after the start it writes an old one again in its new form, and has an unsaved file for that moment. */
const SETTINGS = {
  'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoCheckUpdates': false, 'extensions.ignoreRecommendations': true,
  'workbench.startupEditor': 'none', 'workbench.enableExperiments': false, 'workbench.tips.enabled': false, 'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'chat.disableAIFeatures': true, 'chat.commandCenter.enabled': false, 'git.enabled': false, 'window.commandCenter': false, 'security.workspace.trust.enabled': false,
  // Without a question. "files.hotExit" must not be off: only while it is on, VS Code keeps a copy of an unsaved file when it quits, instead of asking about it and waiting for an answer.
  'window.confirmBeforeClose': 'never',
  // Drawn in the page, a question can be read when something went wrong.
  'window.dialogStyle': 'custom',
  // Draws terminals as text that a test can read.
  'terminal.integrated.gpuAcceleration': 'off',
}

/** The folders of the system's own programs, so no Claude Code of the owner's is found in there. */
const SYSTEM_PATH = isWindows ? [`${process.env.SystemRoot}\\System32`] : ['/usr/bin', '/bin']
const SYSTEM = { darwin: 'osx', win32: 'windows' }[process.platform as string] ?? 'linux'

/** Waits until something is true. False when it took too long. It looks once more at the end, because one look can take longer than the wait: Windows needed up to 12 seconds to list its processes. */
export async function until(check: () => boolean, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; !check();) {
    if (Date.now() > end) return check()
    await new Promise((r) => setTimeout(r, 250))
  }
  return true
}

/** `started` is only known on Windows, which soon gives the ID of an ended program to a new one. It is in UTC, so that it also only grows when the clocks change. */
interface Process { pid: number; parent: number; started: number; command: string }

function processes(): Process[] {
  const text = process.platform === 'win32'
    ? execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().Ticks } else { 0 }) $($_.CommandLine)" }'], { encoding: 'utf8', maxBuffer: 1e8 })
    : execFileSync('ps', ['-axww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 1e8 }).replace(/^(\s*\d+\s+\d+)/gm, '$1 0')
  return [...text.matchAll(/^\s*(\d+)\s+(\d+)\s+(\d+)\s(.*)$/gm)].map(([, pid, parent, started, command]) => ({ pid: Number(pid), parent: Number(parent), started: Number(started), command: command! }))
}

/**
 * A program and all that it started. On Windows a program keeps the ID of its parent when that has ended, and a new one may get this ID.
 * So one that is older than its parent is not its child: it may be anything, and what is in the family gets ended.
 */
export function familyOf(all: Process[], root: number | undefined): Process[] {
  const found = all.filter((p) => p.pid === root)
  for (const p of found) found.push(...all.filter((c) => c.parent === p.pid && c.started >= p.started && !found.includes(c)))
  return found
}

/** Those that were seen and still run. Another program may have got the ID of one since. */
export const stillRunning = (all: Process[], seen: ReadonlyMap<number, Process>): Process[] =>
  all.filter((p) => { const was = seen.get(p.pid); return was?.command === p.command && was.started === p.started })

/** Ends them at once, and returns those that were still there. The list may be old: Windows can take seconds to make it. */
export const endNow = (found: Process[]): Process[] =>
  found.filter(({ pid }) => { try { process.kill(pid, 'SIGKILL'); return true } catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH' } })

/**
 * Asks a program to quit through Playwright. When that has lost its connection, it says at once that the program is closed, which goes on running.
 * Then the program is told with `tell`. Late means that it still ran after this time.
 */
export async function askToQuit(main: ChildProcess, close: () => Promise<void>, tell: () => void, ms: number): Promise<'ended' | 'lost' | 'late'> {
  const over = () => main.exitCode !== null || main.signalCode !== null, end = Date.now() + ms
  if (over()) return 'ended'
  const answered = await Promise.race([close().then(() => true, () => true), new Promise<false>((r) => { setTimeout(() => r(false), ms).unref() })])
  if (!answered) return over() ? 'ended' : 'late'
  // The news of its end may come a moment after the answer.
  if (await until(over, 1_000)) return 'ended'
  tell()
  await until(over, Math.max(0, end - Date.now()))
  return 'lost'
}

/**
 * Sends an app behind the user's windows. The answer can get lost although the work is done: Playwright then says that the promise was garbage collected,
 * once in 20 of 24 starts of VS Code, which is busy loading itself. So only what the app says when it is asked counts, and without a yes it is told again, which does no harm.
 * After a second no it is given up, because its window comes a fraction of a second later.
 */
export async function sendBehind(tell: () => Promise<void>, ask: () => Promise<boolean>): Promise<void> {
  let why: unknown
  for (let lost = 0, no = 0; lost < 10 && no < 2;) {
    try { await tell() } catch (error) { why = error }
    try { if (await ask()) return; no++ } catch (error) { why = error; lost++ }
  }
  throw new Error(`VS Code did not go behind the other windows. ${why instanceof Error ? why.message : ''}`.trim())
}

/** Whether a command line names a file. Windows may give the drive letter in the other case. */
export const namesFile = (command: string, file: string, platform: NodeJS.Platform = process.platform): boolean =>
  platform === 'win32' ? command.toLowerCase().includes(file.toLowerCase()) : command.includes(file)

export const isRunning = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

/** A VS Code of its own, with a home folder of its own: it can't see the user's settings, extensions, account or agents. */
export class TestCode {
  /** Short, because VS Code's socket in it may have a path of about 100 letters at most. */
  private readonly root = realpathSync.native(mkdtempSync(join(tmpdir(), 'vs-')))
  /** The folder that is open in it. */
  readonly project = join(this.root, 'project')
  /** The file with the user's settings. */
  readonly settings = join(this.root, 'user-data', 'User', 'settings.json')
  /** What it started, by ID. */
  private readonly seen = new Map<number, Process>()
  private app?: ElectronApplication
  private main?: ChildProcess
  page!: Page
  /**
   * The folder of the extension that it runs: the installed one when the window tests have set it up, and otherwise the
   * folder of the project, which is what the preview and the measurements look at.
   */
  readonly extension = process.env.TEST_EXTENSION || source

  /**
   * `claude` is the folder with the stand-in for Claude Code. Without it there is none: the real one costs its owner money.
   * `behind` is for tests: on a Mac nobody sees their windows then. Not for looking, and not for measuring, because a window that nobody sees may cost less.
   */
  constructor(private readonly env: Record<string, string>, settings: object = {}, private readonly claude?: string, private readonly behind = false) {
    const user = join(this.root, 'user-data', 'User')
    for (const folder of [user, join(this.root, 'home'), this.project]) mkdirSync(folder, { recursive: true })
    // Not a login shell, which would put other folders in front of the stand-in.
    const profiles = { plain: isWindows ? { path: 'cmd.exe', args: ['/d'] } : { path: '/bin/sh' } }
    writeFileSync(this.settings, JSON.stringify({ ...SETTINGS, [`terminal.integrated.profiles.${SYSTEM}`]: profiles, [`terminal.integrated.defaultProfile.${SYSTEM}`]: 'plain', ...settings }))
    writeFileSync(join(this.root, 'argv.json'), '{}')
    writeFileSync(join(this.project, 'notes.txt'), 'Made up')
  }

  async start(): Promise<void> {
    // Tests may themselves run in a terminal of VS Code.
    // VS Code leaves a folder in the system's temporary one for every folder of settings.
    const temporary = join(this.root, 't'), temporaries = isWindows ? { TEMP: temporary, TMP: temporary } : { TMPDIR: temporary }
    mkdirSync(temporary, { recursive: true })
    const from = this.extension === source
      ? [`--extensionDevelopmentPath=${source}`, `--extensions-dir=${join(this.root, 'extensions')}`]
      : [`--extensions-dir=${dirname(this.extension)}`]
    this.app = await _electron.launch({
      executablePath: executable(),
      args: [
        ...from, `--user-data-dir=${join(this.root, 'user-data')}`,
        '--skip-welcome', '--skip-release-notes', '--disable-telemetry', '--disable-workspace-trust', '--disable-updates', '--disable-crash-reporter',
        '--use-inmemory-secretstorage', '--password-store=basic', '--use-mock-keychain',
        // The dashboard must work without a network, and VS Code's own questions to the internet aren't needed here.
        '--host-resolver-rules=MAP * ~NOTFOUND', this.project,
      ],
      // The portable folder also holds what VS Code would otherwise read from the home folder. As if started by its command, it doesn't ask the login shell for its environment, which would replace the test folders.
      env: { ...ownEnvironment(this.root), VSCODE_CLI: '1', ...temporaries, ...this.env, PATH: [...(this.claude ? [this.claude] : []), ...SYSTEM_PATH].join(delimiter) },
      // Otherwise Playwright makes one that stays when the program is ended.
      artifactsDir: temporary,
      timeout: 60_000,
    })
    const { app } = this
    this.main = app.process()
    // VS Code has no window yet: that takes it far longer than this.
    if (this.behind && wanted) try { await sendBehind(() => app.evaluate(goBehind), () => app.evaluate(isBehind)) } catch (error) { try { this.kill() } catch { /* It has ended by itself. */ } throw error }
    this.page = await this.app.firstWindow({ timeout: 60_000 })
    await this.ready()
    // As above, a lost answer doesn't mean that nothing was done.
    if (this.behind && wanted) await app.evaluate(bringBack).catch((error) => { if (!String(error).includes('garbage collected')) throw error })
    this.family()
  }

  private async ready(): Promise<void> {
    await this.page.locator('.monaco-workbench .statusbar').waitFor({ timeout: 60_000 })
    // Its commands come with its icon. A list of commands that was opened before that never gets them. The list may have been moved to the panel.
    await this.page.locator('.activitybar, .part.panel').getByRole('tab', { name: /^Subagents/ }).waitFor({ timeout: 60_000 })
  }

  /** Loads the window again. The old one stays for a moment and looks the same, so this waits for the new one. */
  async reload(): Promise<void> {
    await Promise.all([this.page.waitForEvent('load', { timeout: 60_000 }), this.run('Developer: Reload Window')])
    await this.ready()
  }

  /** Every process that belongs to this VS Code. */
  private family(): Process[] {
    // Once it has ended, its ID may belong to another program.
    const found = familyOf(processes(), this.main?.exitCode === null && this.main.signalCode === null ? this.main.pid : undefined)
    for (const p of found) this.seen.set(p.pid, p)
    return found
  }

  /** The IDs of everything it runs, itself included. */
  processes(): number[] { return this.family().map((p) => p.pid) }

  /** The command line of a program it runs. */
  command(pid: number): string { return this.family().find((p) => p.pid === pid)?.command ?? '' }

  /** The IDs of the engines it runs. */
  engines(): number[] { return this.family().filter((p) => p.command.includes('engine-process.mjs')).map((p) => p.pid) }

  /** VS Code itself. On Windows Playwright starts it through `cmd`. */
  private own(): number {
    const own = this.family().find((p) => (isWindows ? p.parent === this.main?.pid && p.command.includes(this.root) : p.pid === this.main?.pid))
    if (!own) throw new Error('There is no VS Code to end')
    return own.pid
  }

  /** Ends it at once, as a crash would. */
  kill(): void { process.kill(this.own(), 'SIGKILL') }

  /** Quits as a user would, and fails when that doesn't work, because the next start would only find the old one. */
  async quit(): Promise<void> {
    const trouble = await this.end()
    if (trouble) throw new Error(trouble)
  }

  /** Quits, and says what went wrong. */
  private async end(): Promise<string | undefined> {
    const { app, main } = this
    if (!app || !main) return undefined
    this.family()
    // Without "force" Windows only asks it to close its window.
    const tell = () => { try { if (isWindows) execFileSync('taskkill', ['/PID', String(this.own())], { stdio: 'ignore' }); else process.kill(this.own(), 'SIGTERM') } catch { /* It ended just now, or what is left gets named. */ } }
    const how = await askToQuit(main, () => app.close(), tell, 15_000)
    const gone = await until(() => !this.left().length, 10_000)
    const what = [...(how === 'lost' ? ['Playwright lost its connection to VS Code, which was still running.'] : []), ...(gone ? [] : [`VS Code did not quit.\n${await this.why()}`])]
    this.app = this.main = undefined
    return what.join('\n') || undefined
  }

  /** What may keep it from quitting: a question that nobody answers, and what its own log says last. */
  private async why(): Promise<string> {
    const silent = ['unknown, the page does not answer'], read = async () => { try { return await this.page.locator('.monaco-dialog-box').allInnerTexts() } catch { return silent } }
    const asked = await Promise.race([read(), new Promise<string[]>((r) => { setTimeout(() => r(silent), 3_000).unref() })])
    const logs = join(this.root, 'user-data', 'logs')
    let log = ''
    // Each start has a folder, named after its time.
    try { log = readFileSync(join(logs, readdirSync(logs).sort().at(-1)!, 'main.log'), 'utf8').trim().split('\n').slice(-20).join('\n') } catch { /* It never got that far. */ }
    return `Open question: ${asked.join('\n') || 'none'}\nEnd of its log:\n${log || 'empty'}`
  }

  private left(): Process[] { return stillRunning(processes(), this.seen) }

  /** Removes everything. Returns what went wrong, and what was still running by then and had to be ended, because nothing should be. */
  async remove(): Promise<string[]> {
    let trouble: string | undefined, left: string[] = []
    try { trouble = await this.end() } finally { left = this.removeNow() }
    return trouble ? [trouble, ...left] : left
  }

  /** The same without waiting, for a program that is about to end. */
  removeNow(): string[] {
    this.family()
    const left = endNow(this.left())
    rmSync(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    return left.map((p) => `${p.pid} ${p.command}`)
  }

  /** Runs a command by its name, as a user would. */
  async run(command: string): Promise<void> {
    const input = this.page.locator('.quick-input-widget input[type="text"]').first()
    // A page that has just loaded takes the focus, and that closes the list of commands. One that stays open is closed, because it looks for the same words only once, even when the command has come since.
    for (let left = 5; ; left--) {
      if (await input.isVisible()) await this.page.keyboard.press('Escape')
      await this.page.keyboard.press('F1')
      try {
        await input.fill(`>${command}`, { timeout: 3_000 })
        await this.page.locator('.quick-input-list .monaco-list-row').filter({ hasText: command }).first().waitFor({ timeout: 5_000 })
        break
      } catch (error) { if (!left) throw error }
    }
    await this.page.keyboard.press('Enter')
    await input.waitFor({ state: 'hidden' })
  }
}
