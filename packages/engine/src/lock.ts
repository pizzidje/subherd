import { mkdir, open, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { isInUse, whenFree } from './files.js'

const LOCK_WAIT = 1_000
const LOCK_RETRY = 20
/** A lock this old was left behind by a crash. */
const LOCK_STALE = 10_000

/** Tells a file from a later one at the same path. */
export interface FileId { ino: number; mtimeMs: number }
const idFrom = ({ ino, mtimeMs }: FileId): FileId => ({ ino, mtimeMs })
/** Null when there is no such file, or no way to tell. */
const idOf = (path: string): Promise<FileId | null> => whenFree(() => stat(path)).then(idFrom, () => null)
const isSame = (a: FileId | null, b: FileId) => a?.ino === b.ino && a.mtimeMs === b.mtimeMs
/** Also one from far ahead: the clock was set back since, and waiting for it could take hours. */
const isStale = ({ mtimeMs }: FileId) => Math.abs(Date.now() - mtimeMs) > LOCK_STALE
const isTaken = (error: unknown) => (error as NodeJS.ErrnoException).code === 'EEXIST' || isInUse(error)

/** Another copy of the app has the lock, or took it over during the work. */
export class LockTaken extends Error {}

async function createLock(path: string): Promise<FileId> {
  const file = await open(path, 'wx', 0o600)
  try { return idFrom(await file.stat()) } finally { await file.close() }
}

/** Deletes the lock only if it is still the one that was seen. A second lock keeps others from replacing it between the look and the delete. */
export async function removeLock(lock: string, seen: FileId): Promise<boolean> {
  const takeover = `${lock}.takeover`
  for (const end = Date.now() + LOCK_WAIT; ;) {
    if (!isSame(await idOf(lock), seen)) return false
    try { await createLock(takeover); break } catch (error) {
      if (!isTaken(error)) throw error
      if (Date.now() > end) return false
    }
    // Known limit: this one goes by age and path only, so two copies that find an old one at the same moment may both take over.
    // That needs a crash during the few lines below, and then two copies that meet within milliseconds.
    const other = await idOf(takeover)
    if (other && isStale(other)) await whenFree(() => rm(takeover, { force: true }))
    else await wait(LOCK_RETRY)
  }
  try {
    if (!isSame(await idOf(lock), seen)) return false
    await whenFree(() => rm(lock))
    return true
  } finally { await whenFree(() => rm(takeover, { force: true })) }
}

async function takeLock(lock: string): Promise<FileId> {
  await mkdir(dirname(lock), { recursive: true, mode: 0o700 })
  for (const end = Date.now() + LOCK_WAIT; ;) {
    try { return await createLock(lock) } catch (error) {
      if (!isTaken(error)) throw error
      // On Windows the other errors can also mean that nothing can be written here.
      if (Date.now() > end) throw (error as NodeJS.ErrnoException).code === 'EEXIST' ? new LockTaken('Another copy has the lock') : error
    }
    const seen = await idOf(lock)
    if (seen && isStale(seen)) await removeLock(lock, seen)
    else await wait(LOCK_RETRY)
  }
}

/**
 * Does the work while no other copy of the app holds the same lock file. Fails without doing it when the lock stays taken for a second.
 * A computer can sleep in the middle of the work, and by then another copy may have taken the lock for a forgotten one: then this
 * fails too, whatever the work says. `stillMine` fails at once in that case, for just before a step that would undo what the other did.
 */
export async function withLock<T>(lock: string, work: (stillMine: () => Promise<void>) => Promise<T>): Promise<T> {
  const mine = await takeLock(lock)
  const stillMine = async () => { if (!isSame(await idOf(lock), mine)) throw new LockTaken('Another copy took over') }
  try {
    const result = await work(stillMine)
    await stillMine()
    return result
  } finally {
    // Says nothing about whether the work was done, and a lock that stays is ignored once it is old.
    await removeLock(lock, mine).catch(() => false)
  }
}
