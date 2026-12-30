import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { writePrivately } from '../src/files.js'
import { SettingsStore } from '../src/settings.js'

/** Windows refuses a file somebody else is using at that moment. */
const refuse = vi.hoisted(() => ({ rename: 0, open: 0, code: 'EPERM' }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  const busy = (what: 'rename' | 'open') => { if (refuse[what]-- > 0) throw Object.assign(new Error('in use'), { code: refuse.code }) }
  return { ...real, rename: async (...a: Parameters<typeof real.rename>) => { busy('rename'); return real.rename(...a) }, open: async (...a: Parameters<typeof real.open>) => { busy('open'); return real.open(...a) } }
})

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'files-')); Object.assign(refuse, { rename: 0, open: 0, code: 'EPERM' }) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test.each(['EPERM', 'EACCES', 'EBUSY'])('a file in use (%s) is written a moment later', async (code) => {
  Object.assign(refuse, { rename: 3, code }); await writePrivately(join(dir, 'a.json'), 'new'); expect(readFileSync(join(dir, 'a.json'), 'utf8')).toBe('new'); expect(readdirSync(dir)).toEqual(['a.json'])
})
test('a file that stays in use is an error, and leaves nothing behind', async () => {
  refuse.rename = Infinity; await expect(writePrivately(join(dir, 'a.json'), 'new')).rejects.toThrow('in use'); expect(readdirSync(dir)).toEqual([])
})
test('another error is not tried again', async () => {
  Object.assign(refuse, { rename: 1, code: 'ENOSPC' }); await expect(writePrivately(join(dir, 'a.json'), 'new')).rejects.toThrow()
})
test('settings are saved although the lock is just being removed by another copy', async () => {
  refuse.open = 2; expect((await new SettingsStore(dir).change({ tokenLimit: 5 })).tokenLimit).toBe(5)
})
