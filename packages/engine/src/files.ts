import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const TRIES = 10
/** No small file that the app reads as a whole is anywhere near this. */
const LARGEST = 5 * 1024 * 1024

/** Windows refuses a file that somebody else is using at that moment. */
export const isInUse = (error: unknown): boolean => ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')

/** Any other error says nothing about whether there is a file, or what is in it. */
export const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT'

/** Tries again for about half a second while the file is in use. */
export async function whenFree<T>(action: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try { return await action() } catch (error) { if (!isInUse(error) || tries === TRIES) throw error }
    await wait(tries * 10)
  }
}

/**
 * A whole file, which has to be an ordinary one, also behind a link. Reading a named pipe would wait for somebody to write, and not
 * even the end of the program stops that. Something like /dev/zero never ends. Both fail here like a folder would.
 */
export async function readOrdinary(path: string, largest = LARGEST): Promise<Buffer> {
  const file = await stat(path)
  if (!file.isFile()) throw Object.assign(new Error('This is no ordinary file'), { code: 'EISDIR' })
  if (file.size > largest) throw Object.assign(new Error('This file is too large'), { code: 'EFBIG' })
  return readFile(path)
}

/** Another text whenever a file has changed, or what is directly in a folder. */
export const stampOf = (path: string): Promise<string> =>
  stat(path).then(({ ino, mtimeMs, size }) => `${ino} ${mtimeMs} ${size}`, (error: NodeJS.ErrnoException) => error.code ?? 'unknown')

/** Writes a file only its owner can read, all at once, so nobody ever sees half of it. */
export async function writePrivately(path: string, text: string | Uint8Array): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  try {
    await writeFile(temporary, text, { mode: 0o600 })
    await whenFree(() => rename(temporary, path))
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}
