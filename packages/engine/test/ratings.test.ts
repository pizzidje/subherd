import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { RatingStore } from '../src/ratings.js'
import { refuse, refuseNothing } from './refuse.js'

vi.mock('node:fs/promises', async (original) => (await import('./refuse.js')).refusing(await original()))
let dir: string, store: RatingStore, other: RatingStore
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ratings-')); store = new RatingStore(dir); other = new RatingStore(dir) })
afterEach(() => { refuseNothing(); rmSync(dir, { recursive: true, force: true }) })
const both = new Map([['a', { agentType: 'qa', rating: 'up' }], ['b', { agentType: 'qa', rating: 'down' }]])

test.each([['one file', 'readFile', ['ratings', 'a.json']], ['the folder', 'readdir', ['ratings']]] as const)('ratings stay when %s cannot be read, and are read again a second later, then two', async (_, action, end) => {
  let now = 0; store = new RatingStore(dir, () => now)
  await other.rate('a', 'qa', 'up'); await other.rate('b', 'qa', 'down'); expect(await store.load()).toEqual(both); const seen = await store.stamp()
  refuse(action, [...end], { times: 2 }); expect(await store.load()).toEqual(both); expect(await store.stamp()).toBe(seen); now = 1_000; const next = await store.stamp(); expect(next).not.toBe(seen); expect(await store.load()).toEqual(both); now = 2_000; expect(await store.stamp()).toBe(next)
  now = 3_000; const last = await store.stamp(); expect(last).not.toBe(next); expect(await store.load()).toEqual(both); now = 100_000; expect(await store.stamp()).toBe(last)
})
test('a rating given anywhere is news at once, also while another one waits for its next try', async () => {
  let now = 0; store = new RatingStore(dir, () => now); await other.rate('a', 'qa', 'up'); const seen = await store.stamp(); refuse('readFile', ['ratings', 'a.json']); await store.load(); expect(await store.stamp()).toBe(seen)
  // The clock of Windows moves in steps of up to 16 ms, and within one of them the folder keeps its time. Two thumbs are further apart.
  await new Promise((r) => setTimeout(r, 50)); await other.rate('b', 'qa', 'down'); expect(await store.stamp()).not.toBe(seen); expect(await store.load()).toEqual(both)
})
test("a rating given here is what stays, not the one before it", async () => {
  await store.rate('a', 'qa', 'up'); await store.load(); await store.rate('a', 'qa', 'down'); refuse('readFile', ['ratings', 'a.json']); expect((await store.load()).get('a')!.rating).toBe('down')
  await store.rate('a', 'qa', null); expect((await store.load()).size).toBe(0)
})
test('a rating taken back elsewhere is gone, and a file in use is tried again', async () => {
  await other.rate('a', 'qa', 'up'); refuse('readFile', ['ratings', 'a.json'], { times: 2, code: 'EBUSY' }); expect((await store.load()).size).toBe(1); await other.rate('a', 'qa', null); expect((await store.load()).size).toBe(0)
})
test('an odd file is no rating, and no reason to look again', async () => {
  mkdirSync(join(dir, 'ratings')); writeFileSync(join(dir, 'ratings', 'a.json'), '{'); const seen = await store.stamp(); expect((await store.load()).size).toBe(0); expect(await store.stamp()).toBe(seen)
})
