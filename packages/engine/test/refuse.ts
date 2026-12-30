import { join } from 'node:path'

type Files = typeof import('node:fs/promises')
type Action = 'readFile' | 'readdir' | 'rename' | 'lstat'
let refused: { action: Action; path: string; times: number; code: string } | undefined

/** Makes an action on a path with this end fail. File permissions can't do that: they mean nothing on Windows or to an administrator. */
export const refuse = (action: Action, end: string[], { times = 1, code = 'EIO' } = {}) => { refused = { action, path: join(...end), times, code } }
export const refuseNothing = () => { refused = interrupted = undefined }
let interrupted: { action: Action; path: string; run: () => Promise<unknown> } | undefined
/** Does something else once, right after an action on a path with this end. */
export const after = (action: Action, end: string[], run: () => Promise<unknown>) => { interrupted = { action, path: join(...end), run } }
/** How often it still has to fail. */
export const refusalsLeft = () => refused?.times ?? 0

/** Every path that anything of `node:fs/promises` or `node:fs` was called with. */
export const touched: string[] = []
/** For `vi.mock` of either: the same functions, which note their paths. */
export function noting<T extends object>(files: T): T {
  const note = (value: unknown) => (typeof value !== 'function' || /^[A-Z]/.test(value.name) ? value : (...args: unknown[]) => { touched.push(...args.filter((a) => typeof a === 'string')); return (value as (...a: unknown[]) => unknown)(...args) })
  const all = Object.fromEntries(Object.entries(files).map(([name, value]) => [name, note(value)]))
  return { ...all, default: all } as unknown as T
}

/** For `vi.mock('node:fs/promises', ...)`. A rename is known by where it goes. */
export function refusing(real: Files): Files {
  const check = (action: Action, path: unknown) => {
    if (refused?.action !== action || !refused.times || !String(path).endsWith(refused.path)) return
    refused.times--
    throw Object.assign(new Error(`${action} refused`), { code: refused.code })
  }
  const wrap = (action: Action, at = 0) => async (...args: unknown[]) => {
    check(action, args[at])
    const result = await (real[action] as (...a: unknown[]) => unknown)(...args), now = interrupted
    if (now?.action === action && String(args[at]).endsWith(now.path)) { interrupted = undefined; await now.run() }
    return result
  }
  return { ...real, readFile: wrap('readFile'), readdir: wrap('readdir'), lstat: wrap('lstat'), rename: wrap('rename', 1) } as Files
}
