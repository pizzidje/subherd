import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createEngine, type Engine, type RunState } from '../src/index.js'
import { FakeClaude, says, user } from './fake-claude.js'

const HOUR = 3_600_000
let fake: FakeClaude, engine: Engine, skew: number
const make = () => createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir, now: () => Date.now() + skew })
beforeEach(() => { skew = 0; fake = new FakeClaude(); engine = make() })
afterEach(async () => { await engine.stop(); fake.remove() })

const session = () => engine.getState().projects[0]?.sessions[0]
const run = (id = 'a1'): RunState | undefined => session()?.runs.find((r) => r.id === id)
// A busy computer can report file changes late. This stays below the 5 second scan, so a broken file watcher still fails
// a test that changes something after `settled`. Before that, the scans that follow a start find changes too.
// The one-second target itself is checked by scripts/measure-speed.mjs.
const soon = (check: () => void, timeout = 4_000) => vi.waitFor(check, { timeout, interval: 20 })
/** Waits until the scans that follow a start are over, so only the file watcher can notice a change within `soon`. */
const settled = () => new Promise((r) => setTimeout(r, 500))
const finish = (id: string, m: string, at?: number) => fake.add(fake.log(id), says(m, { tool: 'SubagentHandback', input: { message: 'secret report' }, at }))

test('shows agents that already exist, with their project', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go'), says('m1', { text: '[[plan]] a | b\n[[step 2/2]] b' }))
  await engine.start()
  expect(engine.getState().projects[0]).toMatchObject({ path: '/work/my-app', name: 'my-app' })
  expect(run()).toMatchObject({ sessionId: 's1', status: 'working', progress: 50, roundCount: 1, usual: null, meta: { agentType: 'qa' } })
})
test('the project with the newest activity comes first', async () => {
  const other = join(fake.claudeDir, 'projects', '-work-zoo', 's2', 'subagents'), log = join(other, 'agent-z1.jsonl'), now = Date.now(), names = () => engine.getState().projects.map((p) => p.name); mkdirSync(other, { recursive: true })
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', now - 2_000)); fake.add(log, { ...user('go', now - 1_000), cwd: '/work/zoo' }); await engine.start(); expect(names()).toEqual(['zoo', 'my-app'])
  fake.add(fake.log('a1'), says('m1', { at: now })); await soon(() => expect(names()).toEqual(['my-app', 'zoo']))
})
test('a new line reaches listeners within a second', async () => {
  // Quiet for so long that its log is read only when the system reports something.
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', Date.now() - 2 * HOUR)); await engine.start(); await settled()
  const seen = vi.fn(); engine.onChange(seen)
  fake.add(fake.log('a1'), says('m1', { output: 77 }))
  await soon(() => { expect(run()!.tokens.output).toBe(77); expect(seen).toHaveBeenCalled() })
})
test('a new agent appears without waiting for the next scan', async () => {
  await engine.start(); await settled(); fake.meta('a2'); fake.add(fake.log('a2'), user('go'))
  await soon(() => expect(run('a2')).toBeDefined())
})
test('an agent without a meta file corrects itself later', async () => {
  fake.add(fake.log('a1'), user('go')); await engine.start()
  expect(run()!.meta.agentType).toBe('unknown agent')
  await settled(); fake.meta('a1'); await soon(() => expect(run()!.meta.agentType).toBe('qa'))
})
test('session totals include nested agents once each', async () => {
  fake.add(fake.mainLog, user('go'), says('main', { output: 1 }))
  fake.meta('a1'); fake.add(fake.log('a1'), says('m1', { output: 10 }))
  fake.meta('a2', { parentAgentId: 'a1' }); fake.add(fake.log('a2'), says('m2', { output: 100 }), says('main', { output: 1 }))
  await engine.start()
  expect(session()!.ownTokens.output).toBe(1)
  expect(session()!.totalTokens.output).toBe(111)
  expect(run('a2')!.parentRunId).toBe('a1')
})
test('compactions count for the agent or parent session they belong to, once', async () => {
  fake.add(fake.mainLog, { ...user('go'), uuid: 'u-main' }, says('main', { output: 1 }))
  fake.meta('a1'); fake.add(fake.log('a1'), { ...user('go'), uuid: 'u-a1' }, says('m1', { output: 10 }))
  fake.compact('u-a1', 'r1', 100); fake.compact('u-main', 'r2', 1_000); fake.compact('u-gone', 'r3', 5_000)
  await engine.start()
  expect(run()!.tokens.output).toBe(110)
  expect(session()!.ownTokens.output).toBe(1_001)
  expect(session()!.totalTokens.output).toBe(1_111)
  fake.compact('u-a1', 'r4', 10_000)
  await soon(() => expect(run()!.tokens.output).toBe(10_110))
  expect(run()!.status).toBe('working')
})
test('a compaction counts for the round it happened in, and in history', async () => {
  const old = Date.now() - 48 * HOUR
  fake.meta('a1'); fake.add(fake.log('a1'), { ...user('go', old), uuid: 'u1' }, says('m1', { at: old + 1 })); finish('a1', 'm2', old + 20)
  fake.add(fake.log('a1'), user('more', old + 30)); finish('a1', 'm3', old + 40)
  fake.compact('u1', 'r1', 100, old + 10)
  for (const f of [fake.log('a1'), fake.metaFile('a1'), fake.compactions]) utimesSync(f, new Date(old), new Date(old))
  await engine.start()
  const [summary] = await engine.loadHistory()
  expect(summary!.tokens.output).toBe(130)
  expect(summary!.rounds.map((r) => r.tokens)).toEqual([120, 10])
})
test('a resumed agent goes from finished back to working with a fresh gauge', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', Date.now() - 5000), says('m1', { text: '[[plan]] a | b', at: Date.now() - 4000 })); finish('a1', 'm2', Date.now() - 3000)
  fake.meta('a1', { finished: true }); utimesSync(fake.metaFile('a1'), new Date(Date.now() - 2000), new Date(Date.now() - 2000))
  await engine.start(); expect(run()).toMatchObject({ status: 'finished', progress: 100 })
  fake.add(fake.log('a1'), user('more'), says('m3'))
  await soon(() => expect(run()).toMatchObject({ status: 'working', progress: null, roundCount: 2 }))
  expect(engine.getRounds('a1')).toHaveLength(2)
})
test('an agent that ended its turn is not finished until Claude Code says so', async () => {
  const ended = says('m1', { text: '[[plan]] a | b\n[[step 2/2]] b' }); ended.message.stop_reason = 'end_turn'
  fake.meta('a1'); fake.add(fake.log('a1'), user('go'), ended); await engine.start()
  expect(run()).toMatchObject({ status: 'working', progress: 50 })
  fake.meta('a1', { finished: true })
  await soon(() => expect(run()).toMatchObject({ status: 'finished', progress: 100 }))
})
test('status changes with time alone', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); await engine.start()
  const seen = vi.fn(); engine.onChange(seen); skew = 3 * 60_000
  await soon(() => { expect(run()!.status).toBe('quiet'); expect(seen).toHaveBeenCalled() }, 2_000)
})
test('reports a log format it cannot read, without quoting it', async () => {
  fake.meta('a1'); appendFileSync(fake.log('a1'), '{"kind":"private words"}\n'.repeat(20)); await engine.start()
  expect(engine.getState().problems).toHaveLength(1)
  expect(engine.getState().problems[0]).toMatch(/can't read this log format/)
  expect(JSON.stringify(engine.getState().problems)).not.toContain('private')
})
test('nothing happens after stop', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); await engine.start()
  const seen = vi.fn(); engine.onChange(seen); await engine.stop()
  fake.add(fake.log('a1'), says('m1')); await new Promise((r) => setTimeout(r, 1200)); expect(seen).not.toHaveBeenCalled()
})
test('changes are grouped to at most 4 updates a second', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); await engine.start()
  const seen = vi.fn(); engine.onChange(seen)
  for (let i = 0; i < 50; i++) { fake.add(fake.log('a1'), says(`m${i}`)); await new Promise((r) => setTimeout(r, 20)) }
  expect(seen.mock.calls.length).toBeGreaterThan(0); expect(seen.mock.calls.length).toBeLessThanOrEqual(6)
})
test('history keeps a run after its log is deleted, and holds no private text', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('secret prompt'), says('m1', { tool: 'Bash', input: { command: 'secret-tool' } })); finish('a1', 'm2')
  await engine.start(); expect(await engine.loadHistory()).toMatchObject([{ id: 'a1', project: '/work/my-app', agentType: 'qa', title: 'Test things', status: 'finished', rounds: [{ toolCalls: 1 }] }])
  await engine.stop(); rmSync(fake.log('a1')); rmSync(fake.metaFile('a1'))
  engine = make(); await engine.start(); expect(await engine.loadHistory()).toHaveLength(1)
  const dir = join(fake.dataDir, 'summaries', 's1')
  expect(readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join()).not.toContain('secret')
})
test('old sessions stay off the live view, reach history, and give the usual use', async () => {
  const old = Date.now() - 48 * HOUR
  for (const n of [1, 2, 3, 4, 5]) {
    fake.meta(`o${n}`); fake.add(fake.log(`o${n}`), user('go', old), ...Array.from({ length: n }, (_, i) => says(`o${n}-${i}`, { tool: 'Bash', at: old + i }))); finish(`o${n}`, `o${n}-end`, old + 9)
    for (const f of [fake.log(`o${n}`), fake.metaFile(`o${n}`)]) utimesSync(f, new Date(old), new Date(old))
  }
  await engine.start(); expect(engine.getState().projects).toEqual([])
  expect(await engine.loadHistory()).toHaveLength(5); await settled()
  const live = new FakeClaude('s2'); live.remove()
  const dir = join(fake.claudeDir, 'projects', '-work-my-app', 's2', 'subagents')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'agent-n1.meta.json'), JSON.stringify({ agentType: 'qa' })); fake.add(join(dir, 'agent-n1.jsonl'), user('go'))
  await soon(() => expect(run('n1')?.usual).toMatchObject({ rounds: 5, toolCalls: { median: 3, p90: 5 } }))
})
test('never writes to the Claude folder', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); finish('a1', 'm1')
  const list = () => readdirSync(fake.claudeDir, { recursive: true }).sort()
  const before = list(); await engine.start(); await engine.loadHistory(); expect(list()).toEqual(before)
})

const age = (hours: number, ...files: string[]) => { const t = new Date(Date.now() - hours * HOUR); for (const f of files) utimesSync(f, t, t) }
test('an agent continued after an old finished mark is working, until the mark is renewed', async () => {
  const at = Date.now() - 60_000
  const ended = says('m1', { at }); ended.message.stop_reason = 'end_turn'
  fake.meta('a1', { finished: true }); utimesSync(fake.metaFile('a1'), new Date(at + 500), new Date(at + 500))
  fake.add(fake.log('a1'), user('go', at - 1000), ended); await engine.start()
  expect(run()!.status).toBe('finished'); await settled()
  fake.add(fake.log('a1'), { ...user('background task done'), isMeta: true, origin: { kind: 'task-notification' } }, says('m2'))
  await soon(() => expect(run()).toMatchObject({ status: 'working', progress: null, roundCount: 1 }))
  fake.meta('a1', { finished: true }); await soon(() => expect(run()!.status).toBe('finished'))
})
test('starting and stopping quickly leaves nothing running', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); finish('a1', 'm1')
  const timers = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout' || r === 'FSEventWrap').length
  const before = timers()
  void engine.start(); void engine.stop(); await engine.start()
  await new Promise((r) => setTimeout(r, 100)); await engine.stop()
  // A closed watcher still counts until the event loop turns, and Linux has one for every file and folder.
  await expect.poll(timers, { timeout: 2_000 }).toBeLessThanOrEqual(before)
  await engine.start(); expect(run()).toBeDefined()
})
test('history follows later corrections to the name and to compactions', async () => {
  fake.add(fake.log('a1'), { ...user('go'), uuid: 'u1' }); finish('a1', 'm1'); await engine.start()
  expect((await engine.loadHistory())[0]!.agentType).toBe('unknown agent'); await settled()
  fake.meta('a1'); fake.compact('u1', 'r1', 1_000)
  await soon(() => expect(run()).toMatchObject({ meta: { agentType: 'qa' }, tokens: { output: 1_010 } }))
  await engine.stop(); skew = 48 * HOUR
  engine = make(); await engine.start(); expect(engine.getState().projects).toEqual([])
  expect((await engine.loadHistory())[0]).toMatchObject({ agentType: 'qa', tokens: { output: 1_010 } })
})
test('stopping a follow-up does not change how the first round ended', async () => {
  fake.add(fake.log('a1'), user('go', Date.now() - 5000)); finish('a1', 'm1', Date.now() - 4000); fake.add(fake.log('a1'), user('more', Date.now() - 100))
  fake.meta('a1', { stoppedByUser: true }); await engine.start()
  expect((await engine.loadHistory())[0]!.rounds.map((r) => r.status)).toEqual(['finished', 'stopped'])
})
test('history names the same project as the live view', async () => {
  fake.add(fake.mainLog, user('go')); fake.meta('a1')
  fake.add(fake.log('a1'), { ...user('go'), cwd: '/work/my-app/worktree' }); finish('a1', 'm1')
  age(48, fake.mainLog, fake.log('a1'), fake.metaFile('a1')); await engine.start()
  expect((await engine.loadHistory())[0]!.project).toBe('/work/my-app')
})
test('the first agent ever appears quickly', async () => {
  rmSync(join(fake.claudeDir, 'projects'), { recursive: true }); await engine.start()
  mkdirSync(fake.subagents, { recursive: true }); fake.meta('a1'); fake.add(fake.log('a1'), user('go'))
  await soon(() => expect(run()).toBeDefined())
})
test('responses whose token counts have an unknown shape are reported, not shown as free', async () => {
  const odd = says('m1'); (odd.message as { usage: object }).usage = { tokens_out: 5 }
  fake.meta('a1'); fake.add(fake.log('a1'), user('go'), odd); await engine.start()
  expect(engine.getState().problems.join()).toMatch(/token counts/)
})
test.skipIf(process.platform === 'win32')('saved history is readable by its owner only', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); finish('a1', 'm1'); await engine.start()
  const dir = join(fake.dataDir, 'summaries', 's1')
  expect(statSync(dir).mode & 0o077).toBe(0); expect(statSync(join(dir, 'a1.json')).mode & 0o077).toBe(0)
})
test('nothing is saved after stop', async () => {
  for (let i = 0; i < 40; i++) { fake.meta(`a${i}`); fake.add(fake.log(`a${i}`), user('go')); finish(`a${i}`, `m${i}`) }
  const saved = () => { try { return readdirSync(join(fake.dataDir, 'summaries', 's1')).length } catch { return 0 } }
  void engine.start(); await engine.stop()
  const atStop = saved(); await new Promise((r) => setTimeout(r, 200))
  expect(saved()).toBe(atStop)
})
test('a log that is started over is counted again from the beginning', async () => {
  fake.meta('a1'); fake.add(fake.mainLog, user('go'), says('p1')); fake.add(fake.log('a1'), user('go'), says('m1'), says('m2')); await engine.start()
  const session = () => engine.getState().projects[0]!.sessions[0]!
  expect(session().totalTokens.output).toBe(30)
  writeFileSync(fake.log('a1'), ''); fake.add(fake.log('a1'), says('m3'))
  await soon(() => { expect(session().totalTokens.output).toBe(20); expect(run()!.tokens.output).toBe(10) })
})
test("today counts subagents' responses since midnight, and starts again the next day", async () => {
  const midnight = new Date().setHours(0, 0, 0, 0); let now = midnight + 2 * HOUR
  engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir, now: () => now })
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', midnight - 120_000), says('m1', { at: midnight - 60_000, output: 1 }), says('m2', { at: midnight + 60_000, output: 20 }))
  fake.add(fake.mainLog, user('go', midnight), says('p1', { at: midnight + 60_000, output: 300 }))
  await engine.start()
  expect(engine.getState().today.tokens.output).toBe(20)
  now = midnight + 25 * HOUR; expect(engine.getState().today.tokens.output).toBe(0)
})
test('an agent created just before file watching starts still appears quickly', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go'))
  let created = false
  const e: Engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir, now: () => {
    // The first scan has read the folders by the time it has a project to show.
    if (!created && e) { created = true; if (e.getState().projects.length) { fake.meta('late'); fake.add(fake.log('late'), user('go')) } else created = false }
    return Date.now()
  } })
  engine = e; await engine.start(); expect(created).toBe(true)
  await soon(() => expect(run('late')).toBeDefined(), 1_000)
})
test('remembers that checklists work, also from saved runs', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go'), says('m1', { text: 'hello' })); await engine.start(); expect(engine.getState().checklistSeen).toBe(false)
  fake.add(fake.log('a1'), says('m2', { text: '[[plan]] a | b' })); await soon(() => expect(engine.getState().checklistSeen).toBe(true))
  finish('a1', 'm3'); fake.meta('a1', { finished: true }); await soon(() => expect(readFileSync(join(fake.dataDir, 'summaries', 's1', 'a1.json'), 'utf8')).toContain('"status":"finished"'), 7_000); await engine.stop(); rmSync(fake.log('a1'))
  engine = make(); await engine.start(); expect(engine.getState().projects).toEqual([]); expect(engine.getState().checklistSeen).toBe(true)
}, 15_000)
test('a summary from before signals were kept is made again while its log exists', async () => {
  const old = Date.now() - 48 * HOUR, path = join(fake.dataDir, 'summaries', 's1', 'a1.json')
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', old), ...[1, 2, 3, 4].map((i) => says(`m${i}`, { tool: 'Grep', input: { pattern: 'x' }, at: old + i }))); utimesSync(fake.log('a1'), old / 1000, old / 1000)
  await engine.start(); expect((await engine.loadHistory())[0]!.signals).toEqual([{ signal: 'repeating', callIds: ['t-m1', 't-m2', 't-m3', 't-m4'] }]); await engine.stop()
  const { summary: { signals: _, ...summary }, ...saved } = JSON.parse(readFileSync(path, 'utf8')); writeFileSync(path, JSON.stringify({ ...saved, summary }))
  engine = make(); await engine.start(); expect(engine.getSummaries()[0]!.signals).toBeUndefined(); await engine.loadHistory(); expect(engine.getSummaries()[0]!.signals).toHaveLength(1)
})
test('a summary from before it said whether the agent is built in is made again while its log exists, and otherwise goes by the name', async () => {
  const old = Date.now() - 48 * HOUR, file = (id: string) => join(fake.dataDir, 'summaries', 's1', `${id}.json`), known = () => Object.fromEntries(engine.getSummaries().map((s) => [s.id, s.isBuiltIn]))
  for (const [id, agentType, isBuiltIn] of [['a1', 'Explore', true], ['a2', 'Explore', true], ['a3', 'mine', false], ['a4', 'mine', false]] as const) { fake.meta(id, { agentType, isBuiltIn }); fake.add(fake.log(id), user('go', old)); utimesSync(fake.log(id), old / 1000, old / 1000) }
  await engine.start(); await engine.loadHistory(); expect(known()).toEqual({ a1: true, a2: true, a3: false, a4: false }); await engine.stop()
  for (const id of ['a1', 'a2', 'a3', 'a4']) { const { summary: { isBuiltIn: _, ...summary }, ...saved } = JSON.parse(readFileSync(file(id), 'utf8')); writeFileSync(file(id), JSON.stringify({ ...saved, summary })) }
  for (const id of ['a2', 'a4']) { rmSync(fake.log(id)); rmSync(fake.metaFile(id)) }
  engine = make(); await engine.start(); expect(known()).toEqual({ a1: undefined, a2: undefined, a3: undefined, a4: undefined }); await engine.loadHistory(); expect(known()).toEqual({ a1: true, a2: true, a3: false, a4: undefined })
})

test('an agent that was stopped together with the whole chat is stopped, though only its log says so, and works again when it goes on', async () => {
  const at = Date.now(), row = (text: string, n: number) => ({ type: 'user', timestamp: new Date(at + n).toISOString(), interruptedBySystem: true, message: { content: [{ type: 'text', text }] } })
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', at), says('m1', { at: at + 1, tool: 'WebFetch', input: { url: 'https://example.com' } })); await engine.start(); expect(run()!.status).toBe('working')
  fake.add(fake.log('a1'), row('[Request interrupted by user for tool use]', 2)); await soon(() => expect(run()!.status).toBe('stopped')); expect((await engine.loadHistory())[0]).toMatchObject({ status: 'stopped', rounds: [{ status: 'stopped' }] })
  fake.add(fake.log('a1'), user('go on', at + 3)); await soon(() => expect(run()!.status).toBe('working')); expect((await engine.getDetails('a1'))!.rounds.map((r) => r.status)).toEqual(['stopped', 'working'])
})
