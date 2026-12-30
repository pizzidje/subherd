import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { openScript } from '../src/open-dashboard.js'
import { openTerminal, run } from '../src/open-terminal.js'
import { ofWindows } from '../src/shell-words.js'
import { isWindows, ODD, onNetwork } from './fake-command.js'

const CMD = 'C:\\Windows\\System32\\cmd.exe'
test('each system opens its own terminal, and Linux tries several', async () => {
  vi.stubEnv('SystemRoot', 'C:\\Windows'); onTestFinished(() => { vi.unstubAllEnvs() })
  const tried: string[][] = [], only = (name: string) => async (program: string, args: string[]) => { tried.push([program, ...args]); return program === name }
  expect(await openTerminal('/r/a1.command', 'darwin', only('/usr/bin/open'))).toBe(true); expect(await openTerminal('C:\\r & s\\a1.cmd', 'win32', only(CMD))).toBe(true); expect(tried).toEqual([['/usr/bin/open', '/r/a1.command'], [CMD, '/d', '/s', '/c', 'set "OPENED_SCRIPT=%SCRIPT_TO_OPEN%" & start "" C:\\Windows\\System32\\cmd.exe /d /s /k ""%OPENED_SCRIPT%""']])
  tried.length = 0; expect(await openTerminal('/r/a1.sh', 'linux', only('konsole'))).toBe(true); expect(tried).toEqual([['x-terminal-emulator', '-e', 'sh', '/r/a1.sh'], ['gnome-terminal', '--', 'sh', '/r/a1.sh'], ['konsole', '-e', 'sh', '/r/a1.sh']])
  expect(await openTerminal('/r/a1.sh', 'linux', only('none'))).toBe(false)
})
test('a program that does not exist counts as not opened', async () => { expect(await run('no-such-terminal', [])).toBe(false); expect(await (isWindows ? run('cmd.exe', ['/c', 'exit 1']) : run('/usr/bin/false', []))).toBe(false); expect(await (isWindows ? run('cmd.exe', ['/c', 'exit 0']) : run('/usr/bin/true', []))).toBe(true) })
test('on Windows the path of the script is in no line, where an & or a percent sign could change it', async () => {
  const script = '\\\\server\\c$\\100% & %PATH%\\a1.cmd'; let given: [string[], object?] | undefined; await openTerminal(script, 'win32', async (_, args, env) => { given = [args, env]; return true })
  // A name that is not known yet stays in the line as it is. So the `cmd` in the new window puts the path in, between its quotes.
  expect(given![0].join(' ')).not.toContain('100%'); expect(given![1]).toEqual({ SCRIPT_TO_OPEN: script, OPENED_SCRIPT: undefined })
})
test.each([['D:\\WinNT', 'D:\\WinNT'], ['c:\\windows', 'c:\\windows'], ['', 'C:\\Windows'], ['Windows', 'C:\\Windows'], ['.\\Windows', 'C:\\Windows'], ['\\\\server\\share', 'C:\\Windows'], ['C:\\a & calc', 'C:\\Windows'], ['C:\\"x', 'C:\\Windows'], ['C:\\%PATH%', 'C:\\Windows']])("a program of Windows is named in full, with %j as Windows' own folder", (root, folder) => {
  vi.stubEnv('SystemRoot', root); onTestFinished(() => { vi.unstubAllEnvs() }); expect(ofWindows('cmd.exe')).toBe(`${folder}\\System32\\cmd.exe`)
})
// Windows looks for a program in the current folder first, and Claude Code stands in the project.
test('a program starts in the home folder, and not in the project', async () => {
  const found = join(homedir(), 'stands-in'), tell = "require('fs').writeFileSync('stands-in',process.cwd())"; onTestFinished(() => rmSync(found, { force: true }))
  expect(await run(process.execPath, ['-e', isWindows ? `"${tell}"` : tell])).toBe(true); expect(readFileSync(found, 'utf8')).toBe(homedir())
})
test('a program gets the names it is given, and not those that are taken away', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'names-')), found = join(dir, 'found'); vi.stubEnv('OPENED_SCRIPT', 'old'); vi.stubEnv('NAMES_FOUND', found); onTestFinished(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })
  const tell = "require('fs').writeFileSync(process.env.NAMES_FOUND,String([process.env.OPENED_SCRIPT,process.env.SCRIPT_TO_OPEN]))", args = ['-e', isWindows ? `"${tell}"` : tell], names = () => vi.waitFor(() => { const text = readFileSync(found, 'utf8'); expect(text).not.toBe(''); rmSync(found); return text }, 10_000)
  await run(process.execPath, args); expect(await names()).toBe('old,'); await run(process.execPath, args, { SCRIPT_TO_OPEN: 'x', OPENED_SCRIPT: undefined }); expect(await names()).toBe(',x')
})
test.runIf(isWindows).each([['with odd signs in its name', (path: string) => path], ['on a network', onNetwork]] as const)('the app starts in a window of its own from a folder %s', async (_, as) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'window-'))), seen = join(dir, 'seen.json'), folder = as(join(dir, ODD, 'a1')); mkdirSync(folder, { recursive: true }); let window: number | undefined, program: number | undefined
  const isRunning = (pid: number) => { try { return process.kill(pid, 0) } catch { return false } }, about = (pid?: number) => (pid === undefined ? 'unknown' : isRunning(pid) ? 'still running' : 'gone')
  // The window stays open until somebody closes it, and Windows keeps a folder that a program has something open in. It ends a
  // program only some time after it was told to, and `maxRetries` doesn't try such a folder again. So this waits for the end, and tries again itself.
  onTestFinished(async () => {
    vi.unstubAllEnvs(); if (window !== undefined) try { process.kill(window) } catch { /* it closed by itself */ }
    await vi.waitFor(() => { try { rmSync(dir, { recursive: true, force: true }) } catch (error) { throw new Error(`${String(error)} The window: ${about(window)}. The stand-in for the app: ${about(program)}.`) } }, { timeout: 10_000, interval: 100 })
  }, 15_000)
  const main = join(folder, 'main.mjs'), script = join(folder, 'a1.cmd'), part = JSON.stringify(`${seen}.part`)
  writeFileSync(main, `import * as fs from 'node:fs'\nfs.writeFileSync(${part}, JSON.stringify({ window: process.ppid, program: process.pid, terminal: process.stdin.isTTY })); fs.renameSync(${part}, ${JSON.stringify(seen)})\n`)
  writeFileSync(script, openScript({ platform: 'win32', folders: {}, node: process.execPath, main })); expect(await openTerminal(script)).toBe(true)
  await vi.waitFor(() => expect(existsSync(seen)).toBe(true), { timeout: 20_000, interval: 50 }); const found = JSON.parse(readFileSync(seen, 'utf8')) as { window: number; program: number; terminal: boolean }; ({ window, program } = found); expect(found.terminal).toBe(true)
  // Nothing but the window is left for the user to close.
  await vi.waitFor(() => expect(isRunning(found.program), 'the app still runs').toBe(false), { timeout: 10_000, interval: 50 }); expect(isRunning(found.window), 'the window is still open').toBe(true)
}, 40_000)
