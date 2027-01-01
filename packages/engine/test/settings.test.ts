import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { removeLock } from '../src/lock.js'
import { DEFAULT_SETTINGS, limitOf } from '../src/settings-shape.js'
import { SettingsStore } from '../src/settings.js'
import { expectMode } from './helpers.js'
import { refuse, refuseNothing } from './refuse.js'

vi.mock('node:fs/promises', async (original) => (await import('./refuse.js')).refusing(await original()))

let dir: string, store: SettingsStore
const file = () => join(dir, 'settings.json'), put = (v: unknown) => writeFileSync(file(), typeof v === 'string' ? v : JSON.stringify(v))
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'settings-')); store = new SettingsStore(dir) })
afterEach(() => { refuseNothing(); rmSync(dir, { recursive: true, force: true }) })

test('starts with no limits and built-in agents shown', async () => {
  expect(await store.load()).toEqual({ tokenLimit: null, agentTokenLimits: {}, hideBuiltIn: false, mascots: {}, dismissed: [], addonOfferClosed: false, agentNotes: true, limitAsked: false, notify: true, stopAtLimit: false }); expect(existsSync(file())).toBe(false)
})
test('keeps changes, privately', async () => {
  const other = join(dir, 'new', 'folder'); const changed = await new SettingsStore(other).change({ tokenLimit: 200_000 }); expect(changed.tokenLimit).toBe(200_000)
  expect((await new SettingsStore(other).load()).tokenLimit).toBe(200_000); expectMode(join(other, 'settings.json'), 0o600); expectMode(other, 0o700)
})
/** What counts beside a file that can't be read: whoever switched notes off there must not get them back. */
const notesOff = { ...DEFAULT_SETTINGS, agentNotes: false }
test('a damaged file gives defaults without notes, and is put aside by the first change', async () => {
  put('{ broken'); expect(await store.load()).toEqual(notesOff); expect(readdirSync(dir)).toEqual(['settings.json']); expect(readFileSync(file(), 'utf8')).toBe('{ broken')
  expect((await store.change({ hideBuiltIn: true })).hideBuiltIn).toBe(true); expect(readFileSync(join(dir, 'settings.damaged.json'), 'utf8')).toBe('{ broken'); expect(JSON.parse(readFileSync(file(), 'utf8')).hideBuiltIn).toBe(true)
})
test.each([['[]'], ['null'], ['7']])('a file holding %s counts as damaged', async (text) => { put(text); expect(await store.load()).toEqual(notesOff); expect(readdirSync(dir)).toEqual(['settings.json']); await store.change({ hideBuiltIn: true }); expect(readFileSync(join(dir, 'settings.damaged.json'), 'utf8')).toBe(text) })
test('one wrong field resets only that field', async () => {
  put({ tokenLimit: 'many', agentTokenLimits: { a: 5, b: -1, c: 'x' }, hideBuiltIn: true, mascots: { a: { body: 'owl', colour: 3 }, b: 'cat' }, dismissed: ['x', 4], addonOfferClosed: 'yes' })
  expect(await store.load()).toEqual({ tokenLimit: null, agentTokenLimits: { a: 5 }, hideBuiltIn: true, mascots: { a: { body: 'owl' } }, dismissed: ['x'], addonOfferClosed: false, agentNotes: true, limitAsked: false, notify: true, stopAtLimit: false })
})
test('two copies changing different things both keep their change', async () => {
  const stores = Array.from({ length: 6 }, () => new SettingsStore(dir))
  await Promise.all([stores[0]!.change({ tokenLimit: 1 }), stores[1]!.change({ hideBuiltIn: true }), stores[2]!.change({ dismissed: { a: true } }), stores[3]!.change({ addonOfferClosed: true }), stores[4]!.change({ mascots: { a: { body: 'owl' } } }), stores[5]!.change({ agentTokenLimits: { a: 9 } })])
  expect(await store.load()).toEqual({ tokenLimit: 1, hideBuiltIn: true, dismissed: ['a'], addonOfferClosed: true, mascots: { a: { body: 'owl' } }, agentTokenLimits: { a: 9 }, agentNotes: true, limitAsked: false, notify: true, stopAtLimit: false }); expect(existsSync(join(dir, 'settings.lock'))).toBe(false)
})
test('a lock left behind by a crash is ignored, a fresh one is respected', async () => {
  const lock = join(dir, 'settings.lock'); writeFileSync(lock, ''); await expect(store.change({ tokenLimit: 1 })).rejects.toThrow(); expect(existsSync(lock)).toBe(true)
  const old = new Date(Date.now() - 11_000); utimesSync(lock, old, old); expect((await store.change({ tokenLimit: 2 })).tokenLimit).toBe(2)
})
test('keeps the newest 1,000 dismissed items', async () => {
  const { dismissed } = await store.change({ dismissed: Object.fromEntries(Array.from({ length: 1_005 }, (_, i) => [`i${i}`, true as const])) }); expect(dismissed).toHaveLength(1_000); expect(dismissed[0]).toBe('i5')
})
test('settings from a newer or an older version survive', async () => { put({ fromTheFuture: { a: 1 }, claudeReviews: false, tokenLimit: 5 }); expect((await store.change({ hideBuiltIn: true })).agentNotes).toBe(true); expect(JSON.parse(readFileSync(file(), 'utf8'))).toMatchObject({ fromTheFuture: { a: 1 }, claudeReviews: false, tokenLimit: 5, hideBuiltIn: true }) })
test('names such as __proto__ are only names', async () => {
  put('{"agentTokenLimits":{"__proto__":5},"mascots":{"constructor":{"body":"owl"}}}'); const s = await store.load(); expect(limitOf(s, '__proto__')).toBe(5); expect(limitOf(s, 'toString')).toBeNull(); expect(({} as Record<string, unknown>).body).toBeUndefined()
})
test('an agent has its own limit, or else the general one', () => {
  const s = { ...DEFAULT_SETTINGS, tokenLimit: 10, agentTokenLimits: { a: 5 } }; expect([limitOf(s, 'a'), limitOf(s, 'b'), limitOf(DEFAULT_SETTINGS, 'a')]).toEqual([5, 10, null])
})
test('a folder in the way of the file does not stop the app', async () => { mkdirSync(file()); expect(await store.load()).toEqual(notesOff) })
test('changes for one agent leave the others alone, and null removes one', async () => {
  await store.change({ agentTokenLimits: { a: 1, b: 2 }, mascots: { a: { body: 'owl' } }, dismissed: { x: true, z: true } }); await store.change({ agentTokenLimits: { b: null, c: 3 }, mascots: { b: { body: 'cat' } }, dismissed: { y: true, z: null } })
  expect(await store.load()).toMatchObject({ agentTokenLimits: { a: 1, c: 3 }, mascots: { a: { body: 'owl' }, b: { body: 'cat' } }, dismissed: ['x', 'y'] })
})
const lock = () => join(dir, 'settings.lock'), takeover = () => join(dir, 'settings.lock.takeover')
/** Moved over the old one, because a system may give a new file the number of one just deleted. */
const lockAgain = () => { writeFileSync(join(dir, 'new'), 'theirs'); renameSync(join(dir, 'new'), lock()) }
const age = (path: string, seconds: number) => { const at = new Date(Date.now() - seconds * 1_000); utimesSync(path, at, at) }
test('a lock is only removed when it is still the one that was seen', async () => {
  writeFileSync(lock(), ''); const seen = statSync(lock()); lockAgain(); expect(await removeLock(lock(), seen)).toBe(false); expect(readFileSync(lock(), 'utf8')).toBe('theirs')
  expect(await removeLock(lock(), statSync(lock()))).toBe(true); expect(await removeLock(lock(), seen)).toBe(false); expect(readdirSync(dir)).toEqual([])
})
test('only one of many removes a lock', async () => {
  writeFileSync(lock(), ''); const seen = statSync(lock()); const removed = await Promise.all(Array.from({ length: 8 }, () => removeLock(lock(), seen))); expect(removed.filter(Boolean)).toHaveLength(1); expect(readdirSync(dir)).toEqual([])
})
test('nobody removes a lock while another copy is doing so, unless that one crashed', async () => {
  writeFileSync(lock(), ''); writeFileSync(takeover(), ''); const seen = statSync(lock()); expect(await removeLock(lock(), seen)).toBe(false); expect(readdirSync(dir).sort()).toEqual(['settings.lock', 'settings.lock.takeover'])
  age(takeover(), 11); expect(await removeLock(lock(), seen)).toBe(true); expect(readdirSync(dir)).toEqual([])
})
test('eight copies that find an old lock all keep their change', async () => {
  writeFileSync(lock(), ''); utimesSync(lock(), new Date(0), new Date(0)); await Promise.all(Array.from({ length: 8 }, (_, i) => new SettingsStore(dir).change({ agentTokenLimits: { [`a${i}`]: i + 1 } })))
  expect((await store.load()).agentTokenLimits).toEqual(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`a${i}`, i + 1]))); expect(readdirSync(dir)).toEqual(['settings.json'])
})
test('a copy that lost its lock while it was busy fails, and leaves the new lock and what the other copy saved alone', async () => {
  const theirs = '{"tokenLimit":7}'; await expect(store.change({ get tokenLimit() { lockAgain(); put(theirs); return 5 } })).rejects.toThrow('Another copy took over'); expect(readFileSync(lock(), 'utf8')).toBe('theirs'); expect(readFileSync(file(), 'utf8')).toBe(theirs)
})
test('reading again gives defaults without a file, and the settings of a good one', async () => {
  expect(await store.reload()).toEqual(DEFAULT_SETTINGS); expect(readdirSync(dir)).toEqual([]); put({ tokenLimit: 5 }); expect(await store.reload()).toEqual({ ...DEFAULT_SETTINGS, tokenLimit: 5 })
})
test.each(['{"tokenLimit": 5,', '', '[]', 'null'])('reading %j again gives nothing and leaves the file alone', async (text) => { put(text); expect(await store.reload()).toBeNull(); expect(readdirSync(dir)).toEqual(['settings.json']); expect(readFileSync(file(), 'utf8')).toBe(text) })
test('something unreadable in place of the file gives nothing', async () => { mkdirSync(file()); expect(await store.reload()).toBeNull() })
const chosen = { tokenLimit: 200_000, agentTokenLimits: { qa: 50_000 }, mascots: { qa: { body: 'owl' } } }, wrong = '{"tokenLimit": 300000,', damaged = () => readFileSync(join(dir, 'settings.damaged.json'), 'utf8')
test('a typo beside the switch does not bring notes back, not even after another change or in the next start', async () => {
  const typo = '{ "agentNotes": false, }'; put(typo); expect((await store.load()).agentNotes).toBe(false); expect(readFileSync(file(), 'utf8')).toBe(typo); expect(readdirSync(dir)).toEqual(['settings.json'])
  expect((await store.change({ hideBuiltIn: true })).agentNotes).toBe(false); expect(damaged()).toBe(typo); expect((await new SettingsStore(dir).load()).agentNotes).toBe(false)
  put(typo); expect((await store.change({ agentNotes: true })).agentNotes).toBe(true)
})
test('nor does it bring the stop at the limit back', async () => {
  await store.change({ tokenLimit: 5, stopAtLimit: true }); put('{ "tokenLimit": 5, "stopAtLimit": false, }'); expect(await store.change({ hideBuiltIn: true })).toMatchObject({ tokenLimit: 5, stopAtLimit: false })
})
test('a copy that knew notes as on does not switch them on in place of a file with a mistake', async () => {
  await store.change({ agentNotes: true, limitAsked: false, notify: true, stopAtLimit: false }); put('{ "agentNotes": false, }'); expect((await store.change({ dismissed: { x: true } })).agentNotes).toBe(false); expect(JSON.parse(readFileSync(file(), 'utf8')).agentNotes).toBe(false)
})
test.each([['changed', (s: SettingsStore) => s.change(chosen)], ['loaded', (s: SettingsStore) => s.load()], ['read again', (s: SettingsStore) => s.reload()]])('a change after a mistake in the file builds on the good settings this copy %s', async (_, learn) => {
  put({ ...chosen, fromTheFuture: 1 }); await learn(store); put(wrong); expect(await store.change({ dismissed: { x: true } })).toEqual({ ...notesOff, ...chosen, dismissed: ['x'] })
  expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ ...notesOff, ...chosen, dismissed: ['x'], fromTheFuture: 1 }); expect(damaged()).toBe(wrong)
})
test('a change after a mistake that was there from the start builds on the defaults', async () => {
  put(wrong); expect(await store.reload()).toBeNull(); expect(await store.change({ dismissed: { x: true } })).toEqual({ ...notesOff, dismissed: ['x'] }); expect(damaged()).toBe(wrong)
})
test('a change after the file was deleted builds on the defaults', async () => { await store.change(chosen); rmSync(file()); expect(await store.change({ dismissed: { x: true } })).toEqual({ ...DEFAULT_SETTINGS, dismissed: ['x'] }) })
const kept = { ...notesOff, ...chosen, dismissed: ['x'] }, dismissX = () => store.change({ dismissed: { x: true } })
test('a file with a mistake that cannot be saved first is not replaced', async () => {
  await store.change(chosen); put(wrong); mkdirSync(join(dir, 'settings.damaged.json')); await expect(dismissX()).rejects.toThrow(); expect(readFileSync(file(), 'utf8')).toBe(wrong); expect(readdirSync(dir).sort()).toEqual(['settings.damaged.json', 'settings.json'])
  rmSync(join(dir, 'settings.damaged.json'), { recursive: true }); expect(await dismissX()).toEqual(kept); expect(damaged()).toBe(wrong)
})
test('when the new file cannot be written, the one with the mistake stays, and so do the good settings here', async () => {
  await store.change(chosen); put(wrong); refuse('rename', ['settings.json'], { code: 'ENOSPC' }); await expect(dismissX()).rejects.toThrow('refused'); expect(readFileSync(file(), 'utf8')).toBe(wrong); expect(damaged()).toBe(wrong)
  expect(await store.reload()).toBeNull(); expect(await dismissX()).toEqual(kept)
})
test('the file with a mistake is saved byte for byte, privately, also when its place is in use for a moment', async () => {
  const bytes = Buffer.from([0x7b, 0xff, 0xfe, 0x0a]); writeFileSync(file(), bytes); refuse('rename', ['settings.damaged.json'], { times: 2, code: 'EBUSY' }); await dismissX()
  expect(readFileSync(join(dir, 'settings.damaged.json')).equals(bytes)).toBe(true); expectMode(join(dir, 'settings.damaged.json'), 0o600)
})
test.each([['', (o: object) => o], [', also when it has a mistake', () => '{"tokenLimit": 30']] as const)('a save that can read the file but not write it leaves the next try in place%s', async (_, content) => {
  let now = 0; store = new SettingsStore(dir, () => now); put(content({ tokenLimit: 30 })); const seen = await store.stamp(); refuse('readFile', ['settings.json']); expect((await store.load()).tokenLimit).toBeNull()
  refuse('rename', ['settings.json'], { code: 'ENOSPC' }); await expect(dismissX()).rejects.toThrow('refused'); expect(await store.stamp()).toBe(seen); now = 1_000; const next = await store.stamp(); expect(next).not.toBe(seen)
  // The next one is saved, so its settings are the ones in use and there is nothing left to try.
  await dismissX(); const saved = await store.stamp(); now = 200_000; expect(await store.stamp()).toBe(saved)
})
test('a file that cannot be read is not replaced, and is read again a second later, then two', async () => {
  let now = 0; store = new SettingsStore(dir, () => now); await store.change(chosen); const seen = await store.stamp(); refuse('readFile', ['settings.json'], { times: 2 }); await expect(dismissX()).rejects.toThrow('refused'); expect(JSON.parse(readFileSync(file(), 'utf8'))).toMatchObject(chosen)
  expect(await store.stamp()).toBe(seen); now = 1_000; const next = await store.stamp(); expect(next).not.toBe(seen); expect(await store.reload()).toBeNull(); expect(await store.stamp()).toBe(next); now = 2_000; expect(await store.stamp()).toBe(next)
  now = 3_000; const last = await store.stamp(); expect(last).not.toBe(next); expect(await store.reload()).toMatchObject(chosen); now = 100_000; expect(await store.stamp()).toBe(last)
})
test('a mistake or a missing file is no reason to look again', async () => {
  for (const make of [() => {}, () => put(wrong)]) { make(); const seen = await store.stamp(); await store.reload(); expect(await store.stamp()).toBe(seen) }
})
test('notes stay switched off when something else changes, until they are switched on again', async () => {
  expect((await store.change({ agentNotes: false })).agentNotes).toBe(false); expect((await new SettingsStore(dir).change({ hideBuiltIn: true })).agentNotes).toBe(false); expect(JSON.parse(readFileSync(file(), 'utf8')).agentNotes).toBe(false)
  expect((await store.change({ agentNotes: true })).agentNotes).toBe(true)
})
test.each([[{}, true], [{ agentNotes: true }, true], [{ agentNotes: false }, false], [{ agentNotes: 'yes' }, false], [{ agentNotes: 1 }, false], [{ agentNotes: null }, false]])('with %j in the file, agents get notes: %s', async (raw, on) => {
  put(raw); expect((await store.load()).agentNotes).toBe(on)
})
test('notes stay switched off when something else changes, also after a mistake in the file, until they are switched on again', async () => {
  await store.change({ agentNotes: false }); expect((await new SettingsStore(dir).change({ hideBuiltIn: true })).agentNotes).toBe(false); expect((await store.change({ agentNotes: true })).agentNotes).toBe(true)
  put('{ "agentNotes": false, }'); expect((await store.load()).agentNotes).toBe(false); expect((await store.change({ hideBuiltIn: false })).agentNotes).toBe(false); expect((await store.change({ agentNotes: true })).agentNotes).toBe(true)
})
test('the answer about the limit lasts, and a stop needs a plain yes', async () => {
  expect(await store.change({ tokenLimit: 5, limitAsked: true, notify: false, stopAtLimit: true })).toMatchObject({ limitAsked: true, notify: false, stopAtLimit: true }); expect(await new SettingsStore(dir).load()).toMatchObject({ limitAsked: true, notify: false, stopAtLimit: true })
  put({ limitAsked: 1, notify: 'no', stopAtLimit: 'true' }); expect(await store.load()).toMatchObject({ limitAsked: false, notify: true, stopAtLimit: false })
})
