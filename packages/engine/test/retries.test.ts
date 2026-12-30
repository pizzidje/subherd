import { beforeEach, expect, test } from 'vitest'
import { Retries } from '../src/retries.js'

let now: number, retries: Retries
beforeEach(() => { now = 5_000; retries = new Retries(() => now) })
/** Looks once a second, as the app does, and gives the seconds at which it read again. */
const readsWithin = (seconds: number, read: () => void) => {
  const from = now, at: number[] = []; let seen = retries.stamp('file')
  while (now < from + seconds * 1_000) { now += 1_000; const stamp = retries.stamp('file'); if (stamp !== seen) { at.push((now - from) / 1_000); read() } seen = stamp }
  return at
}
test('tries again after 1, 2, 4 and 8 seconds, and then every 30', () => { retries.stamp('file'); retries.failed(); expect(readsWithin(110, () => retries.failed())).toEqual([1, 3, 7, 15, 45, 75, 105]) })
test('once it worked there is no reason to look again, and the next failure starts from the beginning', () => {
  retries.stamp('file'); retries.failed(); let left = 2; expect(readsWithin(60, () => { if (left--) retries.failed(); else retries.worked() })).toEqual([1, 3, 7])
  retries.failed(); expect(readsWithin(4, () => retries.failed())).toEqual([1, 3])
})
test('a change is news at once, however long the wait was, and is tried again a second after it failed', () => {
  retries.stamp('file'); retries.failed(); readsWithin(20, () => retries.failed()); const seen = retries.stamp('file'); now += 1_000; expect(retries.stamp('file')).toBe(seen)
  const changed = retries.stamp('other'); expect(changed).not.toBe(seen); retries.failed(); expect(retries.stamp('other')).toBe(changed); now += 1_000; expect(retries.stamp('other')).not.toBe(changed)
})
test('reads for other reasons neither bring a try forward nor put it off', () => {
  const seen = retries.stamp('file'); retries.failed(); now += 500; retries.failed(); expect(retries.stamp('file')).toBe(seen); now += 500; const next = retries.stamp('file'); expect(next).not.toBe(seen); retries.failed()
  now += 500; retries.worked(); expect(retries.stamp('file')).toBe(next); now += 60_000; expect(retries.stamp('file')).toBe(next)
})
test('a look that comes a moment early counts, and a clock that was set back does not stop it', () => {
  const seen = retries.stamp('file'); retries.failed(); now += 800; expect(retries.stamp('file')).toBe(seen); now += 190; expect(retries.stamp('file')).not.toBe(seen); now = 5_000 - 3_600_000; expect(retries.stamp('file')).not.toBe(seen)
})
