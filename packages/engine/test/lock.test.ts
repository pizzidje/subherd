import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { withLock } from '../src/lock.js'
import { expectMode } from './helpers.js'

let dir: string, lock: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lock-')); lock = join(dir, 'data', 'some.lock') })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('makes the folder, holds the lock during the work and gives back the result', async () => {
  expect(await withLock(lock, async () => { expect(existsSync(lock)).toBe(true); return 5 })).toBe(5); expect(existsSync(lock)).toBe(false); expectMode(join(dir, 'data'), 0o700)
})
test('lets go of the lock when the work fails', async () => { await expect(withLock(lock, async () => { throw new Error('no') })).rejects.toThrow('no'); expect(existsSync(lock)).toBe(false) })
test('work under the same lock never overlaps', async () => {
  let busy = 0, most = 0; await Promise.all(Array.from({ length: 5 }, () => withLock(lock, async () => { most = Math.max(most, ++busy); await new Promise((r) => setTimeout(r, 5)); busy-- }))); expect(most).toBe(1)
})
test('does no work without the lock', async () => { await withLock(lock, async () => {}); writeFileSync(lock, ''); let worked = false; await expect(withLock(lock, async () => { worked = true })).rejects.toThrow(); expect(worked).toBe(false); expect(existsSync(lock)).toBe(true) })
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const dated = (seconds: number) => { mkdirSync(join(dir, 'data'), { recursive: true }); writeFileSync(lock, ''); const at = new Date(Date.now() + seconds * 1_000); utimesSync(lock, at, at) }
test('a lock from before the clock was set back is taken over, and one that is only a little ahead is not', async () => {
  dated(3_600); expect(await withLock(lock, async () => 5)).toBe(5); expect(existsSync(lock)).toBe(false)
  dated(8); await expect(withLock(lock, async () => 5)).rejects.toThrow(); expect(existsSync(lock)).toBe(true)
})
/** What another copy does when this one was suspended for longer than a lock counts. */
const takeOver = async () => { rmSync(lock); await pause(20); writeFileSync(lock, 'theirs') }
test('work whose lock was taken over meanwhile fails, and leaves the new lock alone', async () => {
  await expect(withLock(lock, async () => { await takeOver(); return 5 })).rejects.toThrow('Another copy took over'); expect(readFileSync(lock, 'utf8')).toBe('theirs')
  rmSync(lock); await expect(withLock(lock, async () => { rmSync(lock) })).rejects.toThrow('Another copy took over')
})
test('the work can ask whether the lock is still its own before it changes anything', async () => {
  let wrote = false; await expect(withLock(lock, async (stillMine) => { await stillMine(); await takeOver(); await stillMine(); wrote = true })).rejects.toThrow('Another copy took over'); expect(wrote).toBe(false)
})
