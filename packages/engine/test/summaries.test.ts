import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createEngine } from '../src/engine.js'
import { isCurrent, SummaryStore, type RunSummary } from '../src/summaries.js'
import { FakeClaude, noted, says, user } from './fake-claude.js'
import { noTokens } from './helpers.js'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'sum-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const round = { agentType: 'qa', endedAt: 2, status: 'finished' as const, toolCalls: 1, durationMs: 1, tokens: 1 }
const summary = (id: string, o: Partial<RunSummary> = {}): RunSummary => ({
  id, sessionId: 's1', project: '/p', agentType: 'qa', title: 't', startedAt: 1, endedAt: 2, status: 'finished', tokens: noTokens, rounds: [round], ...o })

test('a summary survives saving and loading', async () => {
  await new SummaryStore(dir).save({ logChangedAt: 99, summary: summary('a1') })
  expect([...(await new SummaryStore(dir).load()).values()]).toEqual([{ logChangedAt: 99, summary: summary('a1') }])
})
test('a file with the estimated price of an early version is read, and the price goes no further', async () => {
  const store = new SummaryStore(dir), file = join(dir, 'summaries', 's1', 'a1.json'); await store.save({ logChangedAt: 1, summary: summary('a1') })
  // Whatever stands there, even nonsense, must not lose the run.
  for (const cost of [{ usd: 1.5, complete: false }, null]) {
    const old = JSON.stringify({ version: 1, logChangedAt: 1, summary: { ...summary('a1'), cost } }); writeFileSync(file, old)
    expect((await store.load()).get('a1')).toStrictEqual({ logChangedAt: 1, summary: summary('a1') }); expect(readFileSync(file, 'utf8')).toBe(old)
  }
})
test('damaged and foreign files are skipped', async () => {
  const store = new SummaryStore(dir); await store.save({ logChangedAt: 1, summary: summary('a1') })
  mkdirSync(join(dir, 'summaries', 's2')); writeFileSync(join(dir, 'summaries', 's2', 'x.json'), '{"vers'); writeFileSync(join(dir, 'summaries', 's2', 'y.json'), '{"version":1}')
  expect([...(await store.load()).keys()]).toEqual(['a1'])
})
test.each(['1e999', '-1e999'])('a summary with %s as a number is skipped', async (number) => {
  const store = new SummaryStore(dir); await store.save({ logChangedAt: 1, summary: summary('a1') }); const file = join(dir, 'summaries', 's1', 'a1.json'), text = readFileSync(file, 'utf8')
  for (const field of ['"endedAt":2', '"input":0', '"tokens":1']) { expect(text).toContain(field); writeFileSync(file, text.replace(field, `${field.split(':')[0]}:${number}`)); expect((await store.load()).size, field).toBe(0) }
})
test.each([['..', 'settings'], ['s1', '../../settings'], ['s1', ''], ['', 'a1'], ['.', 'a1'], ['s1', 'x'.repeat(201)], ['a/b', 'a1'], ['a\\b', 'a1']])('nothing is saved for the session %j and the run %j', async (sessionId, id) => {
  writeFileSync(join(dir, 'settings.json'), 'mine'); await expect(new SummaryStore(dir).save({ logChangedAt: 1, summary: summary(id, { sessionId }) })).rejects.toThrow(); expect(readdirSync(dir)).toEqual(['settings.json']); expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe('mine')
})
test('two writers at once leave one valid file and no leftovers', async () => {
  await Promise.all(Array.from({ length: 20 }, (_, i) => new SummaryStore(dir).save({ logChangedAt: i, summary: summary('a1', { endedAt: i }) })))
  expect((await new SummaryStore(dir).load()).size).toBe(1)
  expect(readdirSync(join(dir, 'summaries', 's1'))).toEqual(['a1.json'])
})
test('nothing saved yet is fine', async () => {
  expect((await new SummaryStore(join(dir, 'none')).load()).size).toBe(0)
})
test.each([
  { rounds: [] }, { rounds: [null] }, { rounds: [{}] }, { rounds: [{ ...round, tokens: '1' }] }, { rounds: [{ ...round, status: 'odd' }] }, { signals: 5 }, { signals: [{ signal: 'odd', callIds: [] }] }, { signals: [{ signal: 'stuck' }] },
  { agentType: undefined }, { title: 5 }, { project: null }, { startedAt: null }, { endedAt: '2' }, { status: 'odd' }, { tokens: undefined }, { tokens: { input: 1 } }, { model: 5 }, { isBuiltIn: 'yes' },
  { lesson: 'x' }, { lesson: null }, { lesson: { text: 'x' } }, { lesson: { text: '', callIds: [] } }, { lesson: { text: 'x'.repeat(302), callIds: [] } }, { lesson: { text: 5, callIds: [] } }, { lesson: { text: 'x', callIds: [5] } },
  // In JSON 1e999 is a number that never ends.
  { startedAt: -8.7e15 }, { endedAt: 1e300 }, { rounds: [{ ...round, endedAt: 1e300 }] }, { rounds: [{ ...round, durationMs: 1e300 }] }, { rounds: [{ ...round, tokens: -1 }] }, { rounds: [{ ...round, toolCalls: -1 }] }, { tokens: { ...noTokens, input: -5 } },
])('an odd summary is skipped: %j', async (odd) => {
  const store = new SummaryStore(dir); await store.save({ logChangedAt: 1, summary: summary('a1') }); await store.save({ logChangedAt: 1, summary: { ...summary('x'), ...odd } as never }); expect([...(await store.load()).keys()]).toEqual(['a1'])
})
test('a full summary is kept as it is', async () => {
  const full = summary('a1', { model: 'opus', rounds: [{ ...round, checklist: true }], signals: [{ signal: 'stuck', callIds: ['c1'] }] }); const store = new SummaryStore(dir); await store.save({ logChangedAt: 1, summary: full }); expect((await store.load()).get('a1')!.summary).toEqual(full)
})

test('a lesson is saved with the summary', async () => {
  const full = summary('a1', { lesson: { text: `${'x'.repeat(300)}…`, callIds: ['c1'] } }); const store = new SummaryStore(dir); await store.save({ logChangedAt: 1, summary: full })
  expect((await store.load()).get('a1')!.summary).toEqual(full)
  expect(isCurrent({ logChangedAt: 1, summary: summary('a1', { signals: [], isBuiltIn: false }) }, { logChangedAt: 1 })).toBe(true)
})

/** The summary that a made-up log gives. */
async function summaryOf(...rows: object[]) {
  const fake = new FakeClaude(); fake.meta('a1'); fake.add(fake.log('a1'), ...rows)
  const engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
  try { await engine.start(); return (await engine.loadHistory())[0]! } finally { await engine.stop(); fake.remove() }
}
const lesson = (id: string, text: string, at: number) => says(id, { at, text: `[[lesson]] ${text}` })
const report = (id: string, at: number) => says(id, { at, tool: 'SubagentHandback', input: { message: 'ok' } })

test('a summary has the lesson of a run with a note', async () => {
  const at = Date.now() - 60_000
  expect((await summaryOf(user('go', at), says('m1', { at, tool: 'Bash' }), ...noted('t-m1', at + 1), lesson('m2', 'Say how.', at + 2))).lesson).toEqual({ text: 'Say how.', callIds: ['t-m1'] })
  expect((await summaryOf(user('go', at), ...noted('t-m1', at + 1), report('h', at + 2), user('more', at + 3), lesson('m2', 'first', at + 4), lesson('m3', 'last', at + 5))).lesson?.text).toBe('last')
})
test('without a note, or with the lesson in an earlier round, a summary has none', async () => {
  const at = Date.now() - 60_000
  expect(await summaryOf(user('go', at), lesson('m1', 'x', at + 1))).not.toHaveProperty('lesson')
  expect(await summaryOf(user('go', at), ...noted('t-m1', at + 1), says('m1', { at: at + 2, text: 'hm' }))).not.toHaveProperty('lesson')
  expect(await summaryOf(user('go', at), lesson('m1', 'x', at + 1), report('h', at + 2), user('more', at + 3), ...noted('t-m2', at + 4))).not.toHaveProperty('lesson')
})
