import { execFileSync, fork, spawn, type ChildProcess } from 'node:child_process'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Child } from '@subherd/host/engine-host'
import type { FromEngine } from '@subherd/host/protocol'
import { FakeClaude, says, user } from '../../engine/test/fake-claude.js'
import { forkEngine } from '../src/engine-child.js'

const vscode = join(import.meta.dirname, '..'), engine = join(vscode, 'dist', 'engine-process.mjs')
const isRunning = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const ended = (pid: number, timeout: number) => expect.poll(() => isRunning(pid), { timeout, interval: 25 }).toBe(false)

let fake: FakeClaude, pids: number[], said: FromEngine[], exits: number, ends: Promise<void>[], current: object, parentCode: string
// Node tells about a new process just before it has an ID.
const remember = (m: unknown) => { queueMicrotask(() => { const { pid } = (m as { process: { pid?: number } }).process; if (pid !== undefined) pids.push(pid) }) }
beforeAll(async () => {
  execFileSync(process.execPath, [join(vscode, 'build.mjs')], { stdio: 'pipe' })
  const contents = `
    import { subscribe } from 'node:diagnostics_channel'
    import { forkEngine } from './engine-child.ts'
    let engine
    subscribe('child_process', (m) => { engine = m.process })
    const child = forkEngine(process.argv[2])
    if (process.argv[3] === 'started') console.log(engine.pid)
    child.onMessage((m) => { if (m.type === 'board' && process.argv[3] === 'board') console.log(engine.pid) })`
  const { outputFiles } = await build({ stdin: { contents, resolveDir: join(vscode, 'src') }, bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'warning' })
  parentCode = outputFiles[0]!.text
}, 60_000)
beforeEach(() => {
  fake = new FakeClaude(); vi.stubEnv('CLAUDE_CONFIG_DIR', fake.claudeDir); vi.stubEnv('SUBHERD_HOME', fake.dataDir)
  fake.meta('a1', { agentType: 'first-agent' }); fake.add(fake.log('a1'), user('go'), says('m1', { tool: 'Bash', input: { command: 'npm test' } }))
  pids = []; said = []; exits = 0; ends = []; current = {}; subscribe('child_process', remember)
})
afterEach(async () => {
  unsubscribe('child_process', remember); vi.unstubAllEnvs()
  for (const pid of pids) if (isRunning(pid)) process.kill(pid, 'SIGKILL')
  for (const pid of pids) await ended(pid, 8_000)
  // Node may tell about the end a moment after the process is gone.
  await Promise.all(ends)
  fake.remove()
}, 20_000)

/** Counts what an engine tells, but only for the test that started it. */
function listen(child: Child): Child {
  const own = current
  child.onMessage((m) => { if (own === current) said.push(m) })
  ends.push(new Promise((done) => { child.onExit(() => { if (own === current) exits++; done() }) }))
  return child
}
const start = () => listen(forkEngine(engine))
const agents = () => said.filter((m) => m.type === 'board').at(-1)?.board.projects.flatMap((p) => p.running).map((c) => c.agentType)
const seesFirst = () => expect.poll(agents, { timeout: 15_000 }).toEqual(['first-agent'])

test('a board arrives, calls are answered, and kill ends it', async () => {
  const child = start(); await seesFirst(); expect(pids).toHaveLength(1)
  child.send({ id: 7, method: 'getHistory', args: [] })
  await expect.poll(() => said.find((m) => m.type === 'reply'), { timeout: 8_000 }).toMatchObject({ id: 7, value: [{ id: 'a1' }] })
  child.kill(); await ended(pids[0]!, 8_000); await expect.poll(() => exits).toBe(1)
  expect(() => child.send({ id: 8, method: 'getHistory', args: [] })).toThrow()
}, 40_000)

test('a crash is reported', async () => {
  start(); await seesFirst(); process.kill(pids[0]!, 'SIGKILL'); await expect.poll(() => exits, { timeout: 8_000 }).toBe(1)
}, 40_000)

test('a debugger on VS Code is not inherited', async () => {
  const before = process.execArgv; process.execArgv = ['--inspect-brk=0']
  try { start(); await seesFirst() } finally { process.execArgv = before }
}, 40_000)

test('a program that cannot be started counts as ended', async () => {
  const before = process.execPath; process.execPath = join(fake.root, 'nothing-here')
  try { start(); await expect.poll(() => exits, { timeout: 8_000 }).toBe(1) } finally { process.execPath = before }
  expect(pids).toEqual([])
}, 40_000)

test.each([['a crash', 'exit'], ['a program that cannot be started', 'error']] as const)('%s is reported once, however often it is told', async (_, event) => {
  const before = process.execPath; let engineProcess: ChildProcess | undefined; const watch = (m: unknown) => { engineProcess = (m as { process: ChildProcess }).process }; subscribe('child_process', watch)
  if (event === 'error') process.execPath = join(fake.root, 'nothing-here')
  try { start() } finally { process.execPath = before; unsubscribe('child_process', watch) }
  if (event === 'exit') { await seesFirst(); process.kill(pids[0]!, 'SIGKILL') }
  await expect.poll(() => exits, { timeout: 8_000 }).toBeGreaterThan(0)
  // Node doesn't promise to tell it only once.
  engineProcess!.emit('exit', 1, null); engineProcess!.emit('error', new Error('again')); engineProcess!.emit('exit', 1, null); expect(exits).toBe(1)
}, 40_000)

test('a system error that is thrown at once counts as an end too, and not before anyone listens', async () => {
  const child = listen(forkEngine('no\0file')); expect(exits).toBe(0)
  await expect.poll(() => exits).toBe(1); expect(() => child.send({ id: 1, method: 'getHistory', args: [] })).toThrow(); child.kill(); expect(exits).toBe(1)
})

/** A stand-in for VS Code. It starts the engine as the extension does, and says which process that is: at once, or once it has a board. */
async function standIn(when: 'started' | 'board') {
  const parent = join(fake.root, 'parent.mjs'); writeFileSync(parent, parentCode)
  const app = spawn(process.execPath, [parent, engine, when], { stdio: ['ignore', 'pipe', 'inherit'] })
  const [line] = await once(app.stdout, 'data') as [Buffer]
  const pid = Number(String(line).split('\n')[0]); pids.push(pid)
  return { app, pid }
}

test('it ends within two seconds when VS Code is killed', async () => {
  const { app, pid } = await standIn('board'); expect(isRunning(pid)).toBe(true)
  app.kill('SIGKILL'); await once(app, 'exit'); await ended(pid, 2_000)
}, 40_000)

test('it also ends when VS Code is killed while it is still loading', async () => {
  const { app, pid } = await standIn('started'); app.kill('SIGKILL'); await ended(pid, 8_000)
}, 40_000)

test('it ends when the channel closed before it was loaded', async () => {
  // Not every version of Node tells about a channel that closes this early, so this waits for the close before it lets the engine load.
  const closed = 'data:text/javascript,await new Promise((r) => process.once("disconnect", r))'
  const child = fork(engine, [], { execArgv: ['--import', closed], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }); child.disconnect()
  await expect.poll(() => child.exitCode, { timeout: 8_000 }).toBe(0)
}, 40_000)
