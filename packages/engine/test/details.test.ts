import { readdirSync, readFileSync, rmSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { noteText } from '../src/details.js'
import { createEngine, type Engine } from '../src/index.js'
import { FakeClaude, noted, says, user } from './fake-claude.js'

const HOUR = 3_600_000
let fake: FakeClaude, engine: Engine
const make = () => createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
beforeEach(() => { fake = new FakeClaude(); engine = make() })
afterEach(async () => { await engine.stop(); fake.remove() })
const result = (id: string, failed: boolean, at: number) => ({ type: 'user', timestamp: new Date(at).toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: failed }] } })

function write(at = Date.now() - 60_000) {
  fake.meta('a1', { agentType: 'dev', model: 'opus' }); fake.meta('b1', { parentAgentId: 'a1', description: 'Child' })
  fake.add(fake.log('b1'), user('go', at))
  fake.add(fake.log('a1'), user('go', at),
    says('m1', { at: at + 1, text: '[[plan]] a | b\n[[step 1/2]] a', tool: 'Bash', input: { command: 'npm test' } }), result('t-m1', true, at + 2),
    says('m2', { at: at + 3, tool: 'Edit', input: { file_path: '/p/x.ts' } }), result('t-m2', false, at + 4),
    says('m3', { at: at + 5, tool: 'Write', input: { file_path: '/p/x.ts' } }), says('m4', { at: at + 6, tool: 'NotebookEdit', input: { notebook_path: '/p/n.ipynb' } }),
    says('m5', { at: at + 7, tool: 'Read', input: { file_path: '/p/read.ts' } }),
    says('m6', { at: at + 8, tool: 'SubagentHandback', input: { message: 'All <b>done</b>' } }),
    user('more', at + 20), says('m7', { at: at + 21, tool: 'Bash', input: { command: 'ls' } }))
}
const expected = {
  id: 'a1', agentType: 'dev', title: 'Test things', model: 'opus', project: '/work/my-app', fromLog: true, tokens: { output: 70 },
  nested: [{ id: 'b1', agentType: 'qa', title: 'Child' }],
  rounds: [{
    index: 0, status: 'finished', progress: 100, toolCalls: 5, tokens: 60, result: 'All <b>done</b>', files: ['/p/x.ts', '/p/n.ipynb'],
    checklist: { steps: ['a', 'b'], current: 1 }, tools: [{ name: 'Bash', count: 1, failed: 1 }, { name: 'Edit', count: 1, failed: 0 }, { name: 'Write' }, { name: 'NotebookEdit' }, { name: 'Read' }],
    errors: [{ callId: 't-m1', text: 'Running npm' }],
  }, { index: 1, toolCalls: 1, tokens: 10 }],
}
const age = (...files: string[]) => { const t = new Date(Date.now() - 48 * HOUR); for (const f of files) utimesSync(f, t, t) }

test('describes a run in the live view', async () => {
  write(); await engine.start()
  expect(await engine.getDetails('a1')).toMatchObject(expected)
})
test('reads an older run from its log', async () => {
  write(Date.now() - 48 * HOUR); age(fake.log('a1'), fake.metaFile('a1'), fake.log('b1'), fake.metaFile('b1')); await engine.start()
  expect(engine.getState().projects).toEqual([])
  expect(await engine.getDetails('a1')).toMatchObject(expected)
})
test('falls back to the saved numbers once the log is gone', async () => {
  write(Date.now() - 48 * HOUR); age(fake.log('a1'), fake.metaFile('a1'), fake.log('b1'), fake.metaFile('b1')); await engine.start()
  await engine.loadHistory(); rmSync(fake.log('a1'))
  const d = await engine.getDetails('a1')
  expect(d).toMatchObject({ fromLog: false, agentType: 'dev', tokens: { output: 70 }, nested: [], rounds: [{ status: 'finished', progress: 100, toolCalls: 5, tokens: 60, tools: [], files: [], errors: [], tokensOverTime: [] }, { status: 'ended', progress: null, toolCalls: 1 }] })
  expect(d!.rounds[0]!.result).toBeUndefined()
})
test('an unknown run gives null', async () => { await engine.start(); expect(await engine.getDetails('nope')).toBeNull() })
test('tokens over time rise and stay short', async () => {
  const at = Date.now() - 60_000
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', at), ...Array.from({ length: 5_000 }, (_, i) => says(`m${i}`, { at: at + i }))); await engine.start()
  const points = (await engine.getDetails('a1'))!.rounds[0]!.tokensOverTime
  expect(points.length).toBeLessThanOrEqual(120); expect(points.at(-1)!.total).toBe(50_000)
  expect(points.every((p, i) => i === 0 || p.total > points[i - 1]!.total)).toBe(true)
})

const work = async () => { await engine.start(); return (await engine.getDetails('a1'))!.rounds.map((r) => ({ request: r.request, earlier: r.earlier, work: r.work })) }
test('tells the work in order: what the agent was asked, said and did', async () => {
  const at = Date.now() - 60_000
  fake.meta('a1'); fake.add(fake.log('a1'), user('Fix the cart', at),
    says('m1', { at: at + 1, text: '[[plan]] Look | Fix\n[[step 1/2]] Look\nThe total is wrong when a code is used.', tool: 'Bash', input: { command: 'npm test -- cart', description: 'Run the cart tests' } }), result('t-m1', true, at + 2),
    says('m2', { at: at + 3, text: '[[step 2/2]] Fix', tool: 'Edit', input: { file_path: '/p/cart.ts' } }), result('t-m2', false, at + 4), says('m3', { at: at + 5, tool: 'Grep', input: { pattern: 'total' } }))
  expect(await work()).toEqual([{ request: 'Fix the cart', earlier: 0, work: [
    { kind: 'said', at: at + 1, text: 'The total is wrong when a code is used.', step: 1 },
    { kind: 'did', at: at + 1, endedAt: at + 2, callId: 't-m1', tool: 'Bash', text: 'Run the cart tests', target: 'npm', failed: true, step: 1 },
    { kind: 'did', at: at + 3, endedAt: at + 4, callId: 't-m2', tool: 'Edit', text: 'Editing cart.ts', target: '/p/cart.ts', failed: false, step: 2 },
    { kind: 'did', at: at + 5, callId: 't-m3', tool: 'Grep', text: 'Searching files for "total"', failed: false, step: 2 },
  ] }])
})
test('each round has its own request, and the report is not repeated as something said', async () => {
  const at = Date.now() - 60_000
  fake.meta('a1'); fake.add(fake.log('a1'), user('First', at), { ...says('m1', { at: at + 1, text: 'All done.' }), message: { ...says('m1', { text: 'All done.' }).message, stop_reason: 'end_turn' } }, user('Second', at + 5), says('m2', { at: at + 6, text: 'On it.' }))
  expect(await work()).toMatchObject([{ request: 'First', work: [] }, { request: 'Second', work: [{ text: 'On it.' }] }])
})
test('long work keeps its newest part, and long texts are cut', async () => {
  const at = Date.now() - 600_000
  fake.meta('a1'); fake.add(fake.log('a1'), user('q'.repeat(50_000), at), ...Array.from({ length: 700 }, (_, i) => says(`m${i}`, { at: at + i + 1, text: `${i} ${'x'.repeat(5_000)}`, tool: 'Bash', input: { command: 'ls', description: 'd'.repeat(5_000) } })))
  const [round] = await work(); expect(round!.work).toHaveLength(200); expect(round!.earlier).toBe(1_200)
  expect(round!.work.at(-1)).toMatchObject({ callId: 't-m699' }); expect(round!.work.at(-2)!.text).toMatch(/^699 x+…$/); expect(JSON.stringify(round).length).toBeLessThan(300_000)
})
test('what an agent was asked, said and ran for is never saved', async () => {
  const at = Date.now() - 60_000
  fake.meta('a1', { finished: true }); fake.add(fake.log('a1'), user('SECRET-1', at), says('m1', { at: at + 1, text: 'SECRET-2', tool: 'Bash', input: { command: 'ls', description: 'SECRET-3' } }), says('m2', { at: at + 2, tool: 'SubagentHandback', input: { message: 'ok' } }))
  await engine.start(); await engine.loadHistory(); await engine.stop()
  const files = readdirSync(fake.dataDir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()); expect(files.length).toBeGreaterThan(0)
  for (const f of files) expect(readFileSync(join(f.parentPath, f.name), 'utf8')).not.toContain('SECRET')
})
test('calls behind a finding are included, however long ago they were', async () => {
  const at = Date.now() - 60_000; fake.meta('a1'); fake.add(fake.log('a1'), user('go', at), ...Array.from({ length: 300 }, (_, i) => says(`m${i}`, { at: at + i, tool: 'Read', input: { file_path: `/p/${i}` } }))); await engine.start()
  const ids = async (find?: string[]) => (await engine.getDetails('a1', find))!.rounds[0]!.work.map((w) => (w.kind === 'did' ? w.callId : ''))
  expect(await ids()).toHaveLength(200); expect((await ids(['t-m3', 't-m7', 't-m299'])).slice(0, 3)).toEqual(['t-m3', 't-m7', 't-m100']); expect((await engine.getDetails('a1', ['t-m3']))!.rounds[0]!.earlier).toBe(99)
})

test('a note stands in the work at its time, and the lesson with the run, also once the log is gone', async () => {
  const at = Date.now() - 48 * HOUR
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', at), says('m1', { at: at + 1, tool: 'Bash', input: { command: 'ls' } }), result('t-m1', true, at + 2), ...noted('t-m1', at + 3),
    says('m2', { at: at + 4, text: '[[lesson]] Say <b>how</b>.' }), says('m3', { at: at + 5, tool: 'SubagentHandback', input: { message: 'Done' } }))
  age(fake.log('a1'), fake.metaFile('a1')); await engine.start()
  const d = (await engine.getDetails('a1'))!
  expect(d.lesson).toBe('Say <b>how</b>.')
  expect(d.rounds[0]!.work).toMatchObject([{ kind: 'did', callId: 't-m1' }, { kind: 'note', at: at + 3, text: 'Subherd told it that "Running ls" has failed 3 times.' }])
  expect(d.rounds[0]!.work).toHaveLength(2)
  expect(d.rounds[0]!.earlier).toBe(0)
  await engine.loadHistory(); rmSync(fake.log('a1'))
  expect(await engine.getDetails('a1')).toMatchObject({ fromLog: false, lesson: 'Say <b>how</b>.' })
})
test('a note names its call as the work list does, also when other calls stand in between, and a call that is not known is "a call"', async () => {
  const at = Date.now() - 60_000; for (const [id, about] of [['a1', 't-m1'], ['a2', 't-gone']] as const) {
    fake.meta(id); fake.add(fake.log(id), user('go', at), says('m1', { at: at + 1, tool: 'Bash', input: { command: 'npm test', description: 'Run the checkout tests' } }), result('t-m1', true, at + 2), says('m2', { at: at + 3, tool: 'Read', input: { file_path: '/p/cart.ts' } }), ...noted(about, at + 4))
  }
  await engine.start(); const note = async (id: string) => (await engine.getDetails(id))!.rounds[0]!.work.find((w) => w.kind === 'note')?.text
  expect(await note('a1')).toBe('Subherd told it that "Run the checkout tests" has failed 3 times.'); expect(await note('a2')).toBe('Subherd told it that a call has failed 3 times.')
})
test('the name in a note is cut, and holds no commands for a terminal and no direction marks', () => {
  const named = (about: string) => noteText({ name: 'Bash', about })
  expect(named('x'.repeat(10_000))).toBe(`Subherd told it that "${'x'.repeat(200)}…" has failed 3 times.`)
  expect(named('a\x1b]0;evil\x07\x1b[2J\x1b[31mb\x9b2J\nc')).toMatch(/^Subherd told it that "[^\p{C}]+" has failed 3 times\.$/u); expect(named('\u202eevil\u2066 \u05e9\u200f')).toBe('Subherd told it that "evil \u05e9" has failed 3 times.')
  for (const nothing of ['\u202e', '\x1b[2J']) expect(named(nothing)).toBe('Subherd told it that a call has failed 3 times.')
})
test('a run without a note has neither', async () => {
  write(); await engine.start()
  const d = (await engine.getDetails('a1'))!
  expect(d).not.toHaveProperty('lesson')
  expect(d.rounds.flatMap((r) => r.work).filter((w) => w.kind === 'note')).toEqual([])
})
test('a report with a lesson line in a code block is shown once', async () => {
  const at = Date.now() - 60_000, text = 'Fixed.\n```\n[[lesson]] in code\n```\nMore.'
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', at), { ...says('m1', { at: at + 1 }), message: { ...says('m1', { text }).message, stop_reason: 'end_turn' } })
  expect(await work()).toMatchObject([{ work: [] }])
})

test('says to which step each thing belongs, and with what it was done', async () => {
  const at = Date.now() - 60_000
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', at), says('m0', { at: at + 1, text: 'Let me look. [[plan]]', tool: 'Read', input: { file_path: '/p/a.ts' } }), says('m1', { at: at + 2, text: '[[plan]] a | b' }),
    says('m2', { at: at + 3, text: '[[step 1/2]] a\nLooking', tool: 'Bash', input: { command: 'TOKEN=secret npm test --key hidden', description: 'Run the tests' } }), says('m3', { at: at + 4, text: '[[step 2/2]] b', tool: 'Edit', input: { file_path: '/p/x.ts' } }))
  await engine.start(); const { work } = (await engine.getDetails('a1'))!.rounds[0]!
  expect(work.map((w) => [w.kind, w.step, w.kind === 'did' ? `${w.tool} ${w.target}` : w.text])).toEqual([
    ['said', undefined, 'Let me look. [[plan]]'], ['did', undefined, 'Read /p/a.ts'], ['said', 1, 'Looking'], ['did', 1, 'Bash npm'], ['did', 2, 'Edit /p/x.ts'],
  ])
  expect(JSON.stringify(work)).not.toMatch(/secret|hidden/)
})

test('work stays with its step when a new plan puts the step in another place', async () => {
  const at = Date.now() - 60_000, did = (n: number, text: string) => says(`m${n}`, { at: at + n, text, tool: 'Read', input: { file_path: `/p/${n}.ts` } })
  fake.meta('a1'); fake.add(fake.log('a1'), user('go', at), did(1, '[[plan]] Read | Old | Fix\n[[step 1/3]] Read'), did(2, '[[step 2/3]] Old'), did(3, '[[step 3/3]] Fix'), did(4, '[[plan]] Read | Fix | Migrate | Test\n[[step 3/4]] Migrate'))
  await engine.start(); const { work } = (await engine.getDetails('a1'))!.rounds[0]!; expect(work.map((w) => w.step)).toEqual([1, undefined, 2, 3])
})
