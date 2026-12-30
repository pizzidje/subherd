import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { NoteStore } from '../src/note-store.js'
import { PERIOD } from '../src/thresholds.js'
import { everythingIn, expectMode } from './helpers.js'

const NOW = 1_800_000_000_000
let dir: string, now: number, store: NoteStore
beforeEach(() => { dir = join(mkdtempSync(join(tmpdir(), 'notes-')), 'data'); now = NOW; store = new NoteStore(dir, () => now) })
afterEach(() => rmSync(join(dir, '..'), { recursive: true, force: true }))
const who = (runId: string, agentType = 'qa', project = '/made/up') => ({ project, agentType, runId })
const notes = () => join(dir, 'notes'), files = () => readdirSync(notes()).sort()

test('a record says only when, in a private file whose name does not tell the agent or the project', async () => {
  expect(await store.has(who('r1'))).toBe(false); expect(await store.claim(who('r1'))).toBe(true); expect(await store.has(who('r1'))).toBe(true); expect(await store.has(who('r2'))).toBe(false)
  const [name] = files(); expect(files()).toHaveLength(1); expect(name).toMatch(/^[0-9a-f]{16}-r1\.json$/); expect(readFileSync(join(notes(), name!), 'utf8')).toBe(`{"version":1,"at":${NOW}}`)
  expectMode(notes(), 0o700); expectMode(join(notes(), name!), 0o600)
})
test('of many claims at once for one run, one is right', async () => {
  const claims = await Promise.all(Array.from({ length: 8 }, () => new NoteStore(dir, () => now).claim(who('r1')))); expect(claims.filter(Boolean)).toHaveLength(1); expect(await store.claim(who('r1'))).toBe(false)
})
test('after a note the next run gets one reminder, and the one after it none', async () => {
  expect(await store.remind(who('r1'))).toBe(false); await store.claim(who('r1')); expect(await store.remind(who('r1'))).toBe(false)
  expect(await store.remind(who('r2'))).toBe(true); expect(await store.remind(who('r3'))).toBe(false); expect(files().map((f) => f.slice(17))).toEqual(['r1.json', 'r1.json.told']); expectMode(join(notes(), files()[1]!), 0o600)
})
test('two notes are two reminders, and only one of two runs that start at once gets the same one', async () => {
  await store.claim(who('r1')); expect((await Promise.all(['a', 'b', 'c'].map((id) => store.remind(who(id))))).filter(Boolean)).toHaveLength(1)
  await store.claim(who('r2')); expect([await store.remind(who('d')), await store.remind(who('e'))]).toEqual([true, false])
})
test('with notes in three other runs every run gets one', async () => {
  for (const id of ['r1', 'r2', 'r3']) await store.claim(who(id)); for (const id of ['a', 'b', 'c', 'd', 'e']) expect(await store.remind(who(id))).toBe(true)
  for (const id of ['r1', 'r2']) await store.remind(who(id)); expect(files().filter((f) => f.endsWith('.told'))).toHaveLength(2)
})
test('another agent or project gets none', async () => {
  await store.claim(who('r1')); expect(await store.remind(who('r2', 'other'))).toBe(false); expect(await store.remind(who('r2', 'qa', '/made'))).toBe(false); expect(await store.remind(who('r2'))).toBe(true)
})
test('a record counts for 30 days, and the next clean-up deletes it with its mark', async () => {
  for (const id of ['r1', 'r2']) await store.claim(who(id)); expect(await store.remind(who('a'))).toBe(true); now += PERIOD; expect(await store.remind(who('b'))).toBe(true); await store.claim(who('r3', 'other')); await store.cleanUp(); expect(files()).toHaveLength(5)
  now += 1; rmSync(join(notes(), files().find((f) => f.endsWith('r2.json.told'))!)); expect(await store.remind(who('c'))).toBe(false); await store.claim(who('r4', 'other')); expect(files()).toHaveLength(5); await store.cleanUp(); expect(files().map((f) => f.slice(17)).sort()).toEqual(['r3.json', 'r4.json'])
})
test('what is not a record stays, however old it is', async () => {
  mkdirSync(join(notes(), '0123456789abcdef-folder.json'), { recursive: true }); const old = '{"version":1,"at":1}'
  for (const name of ['mine.json', '0123456789abcdef-r1.txt', '0123456789ABCDEF-r1.json', '0123456789abcdef-.r1.json', '0123456789abcdef.json', 'x0123456789abcdef-r1.json']) writeFileSync(join(notes(), name), old)
  writeFileSync(join(notes(), '0123456789abcdef-r1.json'), old); const before = files(); expect(await store.claim(who('r1'))).toBe(true); await store.cleanUp()
  expect(files().filter((f) => !f.endsWith('-r1.json') || before.includes(f))).toEqual(before.filter((f) => f !== '0123456789abcdef-r1.json'))
})
test('a damaged record goes by the age of its file', async () => {
  await store.claim(who('r1')); const [name] = files(); writeFileSync(join(notes(), name!), '{ broken'); now = Date.now(); expect(await store.remind(who('a'))).toBe(true)
  now += PERIOD + 60_000; await store.claim(who('r2')); await store.cleanUp(); expect(files().map((f) => f.slice(17))).toEqual(['r2.json'])
})
test('a folder that cannot be made, or a file in its place, means no note and no reminder', async () => {
  writeFileSync(dir, 'mine'); expect([await store.claim(who('r1')), await store.remind(who('r2')), await store.has(who('r1'))]).toEqual([false, false, false]); expect(readFileSync(dir, 'utf8')).toBe('mine')
  rmSync(dir); mkdirSync(dir); writeFileSync(notes(), 'mine'); expect([await store.claim(who('r1')), await store.remind(who('r2'))]).toEqual([false, false]); expect(readFileSync(notes(), 'utf8')).toBe('mine')
})
test('only the folder for notes is written, and asking makes nothing', async () => {
  await store.remind(who('r1')); await store.has(who('r1')); expect(existsSync(dir)).toBe(false); mkdirSync(dir); writeFileSync(join(dir, 'settings.json'), '{}'); const before = everythingIn(dir)
  await store.claim(who('r1')); await store.remind(who('r2')); expect(everythingIn(dir).filter(([name]) => !String(name).startsWith('notes'))).toEqual(before)
})
test('a time more than a day ahead is wrong, so that record is an old one', async () => {
  const DAY = 86_400_000; now += DAY; await store.claim(who('r1')); now = NOW; expect(await store.remind(who('a'))).toBe(true); await store.cleanUp(); expect(files()).toHaveLength(2)
  now = NOW + 5 * DAY; await store.claim(who('r2')); now = NOW + 4 * DAY - 1; expect(await store.remind(who('b'))).toBe(false); await store.cleanUp(); expect(files().map((f) => f.slice(17))).toEqual(['r1.json', 'r1.json.told'])
})
test('one that cannot be deleted does not keep the others', async () => {
  // Several, because nobody knows in which order a system lists them. A folder in place of the mark can't be deleted as a file.
  const ids = Array.from({ length: 12 }, (_, i) => `r${i}`), stuck = ids.filter((_, i) => i % 2)
  for (const id of ids) await store.claim(who(id)); for (const name of files()) if (stuck.some((id) => name.endsWith(`-${id}.json`))) mkdirSync(join(notes(), `${name}.told`))
  now += PERIOD + 1; await store.cleanUp(); expect(files().filter((f) => f.endsWith('.json')).map((f) => f.slice(17, -5)).sort()).toEqual(stuck.sort())
})
test('cleaning up where there is nothing makes nothing', async () => { await store.cleanUp(); expect(existsSync(dir)).toBe(false) })
