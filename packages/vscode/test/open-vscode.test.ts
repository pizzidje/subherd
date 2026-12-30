import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { askToQuit, commandScript, endNow, familyOf, namesFile, ownEnvironment, sendBehind, stillRunning, until } from './open-vscode.js'

const made = (pid: number, parent: number, started: number) => ({ pid, parent, started, command: `program ${pid}` })
const ids = (...all: ReturnType<typeof made>[]) => familyOf(all, 10).map((p) => p.pid)

test('the family of a program is what it started, and what that started', () => {
  expect(ids(made(12, 11, 3), made(10, 1, 1), made(11, 10, 2), made(13, 1, 4))).toEqual([10, 11, 12])
  expect(ids(made(11, 10, 2))).toEqual([])
})
test('a program that is older than its supposed parent is not in the family, because Windows gives the ID of an ended program to a new one', () => {
  expect(ids(made(5, 10, 1), made(6, 5, 2), made(10, 1, 3), made(11, 10, 3))).toEqual([10, 11])
})
test('what is ended at the end is only what was seen, not a program that got its ID later', () => {
  const seen = new Map([[11, made(11, 10, 2)], [12, made(12, 10, 2)], [13, made(13, 10, 2)]])
  expect(stillRunning([made(11, 10, 2), made(12, 10, 9), { ...made(13, 10, 2), command: 'another' }, made(14, 10, 2)], seen).map((p) => p.pid)).toEqual([11])
})

/** Programs that run until they are ended. */
const started: ReturnType<typeof spawn>[] = []
async function program() { const p = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); started.push(p); await once(p, 'spawn'); return p }
afterEach(() => { for (const p of started.splice(0)) p.kill('SIGKILL') })
const never = () => new Promise<void>(() => {})

test('only programs that were still there to end are named', () => {
  // A stand-in: another program may have the ID of one that has ended.
  const kill = vi.spyOn(process, 'kill').mockImplementation((pid) => { if (pid === 11) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' }); return true })
  try { expect(endNow([made(11, 1, 1), made(12, 1, 1)]).map((p) => p.pid)).toEqual([12]); expect(kill.mock.calls).toEqual([[11, 'SIGKILL'], [12, 'SIGKILL']]) } finally { kill.mockRestore() }
})
test('a look that took longer than the whole wait is followed by another one', async () => {
  vi.useFakeTimers()
  try {
    const looks = (...answers: boolean[]) => () => { vi.setSystemTime(Date.now() + 12_000); return answers.shift()! }
    expect(await until(looks(false, true), 10_000)).toBe(true); expect(await until(looks(false, false), 10_000)).toBe(false)
  } finally { vi.useRealTimers() }
})
test('a program that quits when it is asked is no trouble', async () => {
  const p = await program(); let told = 0; expect(await askToQuit(p, async () => { p.kill('SIGKILL'); await once(p, 'exit') }, () => { told++ }, 5_000)).toBe('ended'); expect(told).toBe(0)
})
test('when Playwright has lost the program, it is told in another way', async () => {
  const p = await program(); let told = 0; expect(await askToQuit(p, async () => {}, () => { told++; p.kill('SIGKILL') }, 5_000)).toBe('lost'); expect(told).toBe(1); expect(p.signalCode).toBe('SIGKILL')
  const other = await program(); expect(await askToQuit(other, () => Promise.reject(new Error('Gone')), () => { other.kill('SIGKILL') }, 5_000)).toBe('lost')
})
test('a program that does not quit is late', async () => {
  const p = await program(); expect(await askToQuit(p, never, () => {}, 300)).toBe('late'); expect(await askToQuit(p, async () => {}, () => {}, 1_500)).toBe('lost')
})

/** An app that answers as it is told: `told` for each time that it should go behind, `asked` for each time that it is asked whether it is. */
const appThat = (told: (() => void)[], asked: (() => boolean)[]) => ({ tell: async () => told.shift()!(), ask: async () => asked.shift()!(), left: () => asked.length })
const works = () => {}, lost = () => { throw new Error('Resulting promise was garbage collected.') }
test('windows are behind only when the app says so, also when an answer got lost', async () => {
  for (const [told, asked] of [[[works], [() => true]], [[lost], [() => true]], [[lost, works], [() => false, () => true]], [[lost, works], [lost, () => true]]] as [(() => void)[], (() => boolean)[]][]) {
    const { tell, ask } = appThat(told, asked); await sendBehind(tell, ask); expect([told, asked]).toEqual([[], []])
  }
})
test('an app that does not go behind is an error that says why', async () => {
  const no = () => false, ten = <T>(what: T) => Array<T>(10).fill(what)
  // One that says no is given up at once: its window is about to come.
  const stays = appThat([works, works, works], [no, no, no]); await expect(sendBehind(stays.tell, stays.ask)).rejects.toThrow('did not go behind'); expect(stays.left()).toBe(1)
  const silent = appThat(ten(lost), ten(lost)); await expect(sendBehind(silent.tell, silent.ask)).rejects.toThrow('garbage collected'); expect(silent.left()).toBe(0)
})

test('a command line names a file, whatever the case of the drive letter that Windows gives it', () => {
  const file = 'C:\\Temp\\ext\\dist\\engine-process.mjs'
  expect(namesFile(`"C:\\Code.exe" c:\\Temp\\ext\\dist\\engine-process.mjs`, file, 'win32')).toBe(true)
  expect(namesFile('/a/code /a/Dist/engine-process.mjs', '/a/dist/engine-process.mjs', 'linux')).toBe(false)
  expect(namesFile('/a/code /a/dist/engine-process.mjs', '/a/dist/engine-process.mjs', 'linux')).toBe(true)
})

const layouts: string[] = []
afterEach(() => { for (const dir of layouts.splice(0)) rmSync(dir, { recursive: true, force: true }) })
/** A made-up VS Code for Windows with a folder for each build, the first one oldest. */
function windows(builds: string[], cmd?: string): { program: string; script: (build: string) => string } {
  const dir = mkdtempSync(join(tmpdir(), 'layout-')); layouts.push(dir)
  const script = (build: string) => join(dir, build, 'resources', 'app', 'out', 'cli.js')
  builds.forEach((build, i) => { mkdirSync(dirname(script(build)), { recursive: true }); writeFileSync(script(build), ''); utimesSync(script(build), 1_000 + i, 1_000 + i) })
  if (cmd !== undefined) { mkdirSync(join(dir, 'bin')); writeFileSync(join(dir, 'bin', 'code.cmd'), cmd) }
  return { program: join(dir, 'Code.exe'), script }
}
test('with two builds beside Code.exe, the one that its own command takes counts, and otherwise the newest', () => {
  // Alphabetically the older one comes first.
  const two = windows(['1111', '2222'])
  expect(commandScript(two.program, 'win32')).toBe(two.script('2222'))
  const reverse = windows(['ffff', 'aaaa'])
  expect(commandScript(reverse.program, 'win32')).toBe(reverse.script('aaaa'))
  // While an update waits, the newest folder is not yet the one that Code.exe belongs to.
  const waiting = windows(['aaaa1111', 'bbbb2222'], '@echo off\r\n"%~dp0..\\Code.exe" "%~dp0..\\aaaa1111\\resources\\app\\out\\cli.js" %*\r\n')
  expect(commandScript(waiting.program, 'win32')).toBe(waiting.script('aaaa1111'))
})

test('a VS Code of the tests has folders of its own for all that the app reads and writes', () => {
  const env = ownEnvironment(join(tmpdir(), 'x'))
  for (const name of ['HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR', 'SUBHERD_HOME']) expect(env[name], name).toContain(join(tmpdir(), 'x', 'home'))
})
