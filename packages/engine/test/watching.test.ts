import { EventEmitter } from 'node:events'
import { rmSync, utimesSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { open } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { discover } from '../src/discover.js'
import { createEngine, type Engine } from '../src/index.js'
import { FakeClaude, says, user } from './fake-claude.js'

/** A system that watches, but reports only what a test lets it report. */
vi.mock('node:fs', async (original) => ({ ...await original<object>(), watch: vi.fn(silent) }))
const silent = vi.hoisted(() => (): FSWatcher => Object.assign(new EventEmitter(), { close: () => {} }) as FSWatcher)
vi.mock('node:fs/promises', async (original) => { const real = await original<typeof import('node:fs/promises')>(); return { ...real, open: vi.fn(real.open) } })
vi.mock('../src/discover.js', async (original) => { const real = await original<typeof import('../src/discover.js')>(); return { ...real, discover: vi.fn(real.discover) } })

let fake: FakeClaude, engine: Engine
// Only the timers are made up, so a slow computer changes nothing. Files are really read.
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  fake = new FakeClaude(); engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
})
afterEach(async () => { await engine.stop(); vi.useRealTimers(); fake.remove() })

const scans = () => vi.mocked(discover).mock.results
const turn = () => new Promise((r) => setImmediate(r))
/** Waits until every scan so far has read the folders, so none of them sees what is written next. */
const scansPassed = async () => { for (let seen = 0; seen < scans().length;) { seen = scans().length; await Promise.all(scans().map((s) => s.value)); await turn() } }
const runs = () => engine.getState().projects[0]?.sessions[0]?.runs.map((r) => r.id)
/** Leaves the made-up timers alone, unlike `expect.poll`, which would move them on to the 5 second scan. */
const appears = async (id: string) => { for (const until = Date.now() + 4_000; !runs() && Date.now() < until;) await turn(); expect(runs()).toEqual([id]) }
const lastWatcher = () => vi.mocked(watch).mock.results.at(-1)!.value as EventEmitter

test('a change right after the start that the system does not report shows long before the 5 second scan', async () => {
  await engine.start(); await scansPassed()
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); vi.advanceTimersByTime(1_000)
  await appears('a1')
})
test('the same goes for a change right after watching begins again', async () => {
  vi.mocked(watch).mockImplementationOnce(() => { throw new Error('no such folder') })
  await engine.start(); vi.advanceTimersByTime(1_000); expect(watch).toHaveBeenCalledTimes(2); await scansPassed()
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); vi.advanceTimersByTime(1_000)
  await appears('a1')
})
test('what changed just before watching begins shows at once', async () => {
  vi.mocked(watch).mockImplementationOnce(() => { fake.meta('a1'); fake.add(fake.log('a1'), user('go')); return Object.assign(new EventEmitter(), { close: () => {} }) as FSWatcher })
  await engine.start(); await appears('a1')
})
test('a stop right after the start leaves nothing running and scans no more', async () => {
  await engine.start(); await engine.stop(); expect(vi.getTimerCount()).toBe(0)
  const before = scans().length; vi.advanceTimersByTime(10_000); expect(scans()).toHaveLength(before)
})
test('watching that keeps failing does not add up scans', async () => {
  await engine.start()
  for (let i = 1; i < 6; i++) {
    expect(watch).toHaveBeenCalledTimes(i); lastWatcher().emit('error', new Error('failed'))
    expect(vi.getTimerCount()).toBe(3) // only the ones that always run
    vi.advanceTimersByTime(1_000)
  }
})

/** Waits until the engine has read all it wanted to read. Made-up time stands still meanwhile, so a slow computer changes nothing. */
const idle = async () => { const { work } = engine as unknown as { work: Set<Promise<unknown>> }; while (work.size) await Promise.all(work) }
const pass = async (ms: number) => { for (let t = 0; t < ms; t += 50) { vi.advanceTimersByTime(50); await idle() } }
/** What the system does when a file changes. */
const report = (path: string) => (vi.mocked(watch).mock.lastCall as unknown as [string, object, (event: string, name: string) => void])[2]('change', relative(join(fake.claudeDir, 'projects'), path))
const write = (id: string, ...rows: object[]) => { fake.add(fake.log(id), ...rows); report(fake.log(id)) }
const run = (id = 'a1') => engine.getState().projects[0]?.sessions[0]?.runs.find((r) => r.id === id)
const output = (id?: string) => run(id)?.tokens.output
const opened = (id = 'a1') => vi.mocked(open).mock.calls.filter(([path]) => path === fake.log(id)).length
const handback = (m: string) => says(m, { tool: 'SubagentHandback', input: { message: 'done' } })
const finished = (id: string) => { fake.meta(id); fake.add(fake.log(id), user('go'), handback(`${id}-end`)) }
/**
 * Agents that have written one line, 600 ms after the start. The scans that follow a start are over, and the next one is at 5,000.
 * Looks are every 500 ms; the ones at 500, 2,500 and 4,500 cover all active agents.
 */
const follow = async (...ids: string[]) => {
  for (const id of ids) { fake.meta(id); fake.add(fake.log(id), user('go')) }
  await engine.start(); await pass(600); vi.mocked(open).mockClear()
}

test('what the system reports is read at the next look, all at once, and nothing else is', async () => {
  await follow('a1', 'a2')
  for (let i = 0; i < 20; i++) write('a1', says(`m${i}`))
  await idle(); expect(opened()).toBe(0)
  await pass(400); expect(output()).toBe(200); expect([opened('a1'), opened('a2')]).toEqual([1, 0])
  await pass(1_000); expect([opened('a1'), opened('a2')]).toEqual([1, 0])
})
test('what the system does not report shows within 2 seconds', async () => {
  await follow('a1'); fake.add(fake.log('a1'), says('m1')); await pass(2_000); expect(output()).toBe(10)
})
test('without a watching system every look covers all agents', async () => {
  vi.mocked(watch).mockImplementation(() => { throw new Error('not here') })
  try { await follow('a1'); for (let i = 1; i < 5; i++) { fake.add(fake.log('a1'), says(`m${i}`)); await pass(500); expect(output()).toBe(10 * i) } } finally { vi.mocked(watch).mockImplementation(silent) }
})
test('a line written and reported while its log is being read is not lost', async () => {
  await follow('a1'); const real = vi.mocked(open).getMockImplementation()!
  let sized = () => {}, goOn = () => {}; const isSized = new Promise<void>((r) => { sized = r }), mayGoOn = new Promise<void>((r) => { goOn = r })
  // This read already knows how far it will go when the second line comes.
  vi.mocked(open).mockImplementationOnce(async (...args) => { const file = await real(...args), stat = file.stat.bind(file); file.stat = (async () => { const s = await stat(); sized(); await mayGoOn; return s }) as typeof file.stat; return file })
  write('a1', says('m1')); vi.advanceTimersByTime(400); await isSized
  write('a1', says('m2')); goOn(); await idle(); expect(output()).toBe(10)
  await pass(500); expect(output()).toBe(20)
})
test('an agent that was finished and goes on is followed again, also when the look covers all active agents', async () => {
  finished('a1'); await follow('a2'); expect(run()!.status).toBe('finished')
  await pass(1_800); write('a1', user('more'), says('m2')); await pass(100); expect(run()).toMatchObject({ status: 'working', roundCount: 2 })
})
test('a log that is made shorter, replaced or deleted before the look is followed as it is then', async () => {
  await follow('a1'); write('a1', says('m1'), says('m2')); await pass(500); expect(output()).toBe(20)
  write('a1', says('m3')); writeFileSync(fake.log('a1'), ''); write('a1', says('m4', { output: 1 })); await pass(500); expect(output()).toBe(1)
  write('a1', says('m5')); rmSync(fake.log('a1')); report(fake.log('a1')); await pass(1_000); expect(output()).toBe(1)
  // Nobody reports that it is back, but a log that could not be read is tried at every look, also at one that does not cover all agents.
  fake.add(fake.log('a1'), user('go')); await pass(500); expect(output()).toBe(0)
})
test.each<[string, (path: string) => void]>([['cut to nothing', (path) => writeFileSync(path, '')], ['deleted', (path) => rmSync(path)]])('a log that is %s and is longer than before at the look is counted from its beginning', async (_how, empty) => {
  await follow('a1'); write('a1', says('m1', { output: 1_000 })); await pass(500); expect(output()).toBe(1_000)
  empty(fake.log('a1')); report(fake.log('a1')); write('a1', user('again'), ...[1, 2, 3, 4, 5, 6].map((i) => says(`n${i}`, { output: 1 })))
  await pass(500); expect(output()).toBe(6); expect(run()!.roundCount).toBe(1)
})
test('an agent that has written nothing for an hour is read only when the system reports it', async () => {
  const at = Date.now() - 90 * 60_000; fake.meta('a1'); fake.add(fake.log('a1'), user('go', at), says('m1', { tool: 'Bash', at }))
  await follow('a2'); expect(run()!.status).toBe('long-step'); await pass(2_000); expect(opened('a2')).toBe(1); expect(opened('a1')).toBe(0)
  write('a1', says('m2')); await pass(500); expect(output()).toBe(20)
})
test('when watching fails, what was already reported is still read', async () => {
  finished('a1'); await follow('a2'); await pass(500); expect(run()!.roundCount).toBe(1)
  write('a1', user('more'), says('m2')); lastWatcher().emit('error', new Error('failed')); await pass(400); expect(run()!.roundCount).toBe(2)
})
test('stopping reads nothing more, and a new start shows what was reported before it', async () => {
  // Some disks keep times so roughly that the scan of a new start sees no difference.
  const minute = Math.floor(Date.now() / 60_000) * 60, sameTime = () => utimesSync(fake.log('a1'), minute, minute)
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); sameTime(); await follow('a2')
  write('a1', says('m1')); sameTime(); await engine.stop(); expect(vi.getTimerCount()).toBe(0)
  vi.advanceTimersByTime(5_000); await idle(); expect(opened()).toBe(0)
  await engine.start(); await pass(500); expect(output()).toBe(10)
})
test('the first line of a new agent is read as soon as it is reported', async () => {
  await follow('a1'); fake.meta('a2'); fake.add(fake.log('a2')); report(fake.log('a2')); await pass(100); expect(run('a2')).toBeUndefined()
  write('a2', user('go')); await idle(); expect(run('a2')).toBeDefined()
})
test('new agents and finished ones are on the board within a second, and a new step within half a second', async () => {
  vi.useRealTimers(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); await follow('a1')
  let shown: (string | number)[] = []; engine.onChange((s) => { shown = s.projects[0]!.sessions[0]!.runs.flatMap((r) => [`${r.id} ${r.status}`, `${r.id} ${r.tokens.output}`]) })
  const until = async (what: string) => { let t = 0; for (; !shown.includes(what); t += 50) { if (t > 3_000) return Infinity; await pass(50) } return t }
  // Another agent keeps writing, and the changes come at any moment between two looks.
  const noise = setInterval(() => write('a1', says(`n${Date.now()}`)), 50)
  for (let i = 0; i < 12; i++) {
    await pass(50 * i); const id = `new${i}`
    fake.meta(id); report(fake.metaFile(id)); write(id, user('go')); expect(await until(`${id} working`)).toBeLessThanOrEqual(1_000)
    await pass(50 * i); write(id, says(`${id}-1`, { output: 7 })); expect(await until(`${id} 7`)).toBeLessThanOrEqual(500)
    write(id, handback(`${id}-2`)); expect(await until(`${id} finished`)).toBeLessThanOrEqual(1_000)
  }
  clearInterval(noise)
})
