import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect } from 'vitest'
import type { LogRow, TokenCounts } from '../src/types.js'

export const noTokens: TokenCounts = { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }

type Response = Extract<LogRow, { kind: 'response' }>

export const prompt = (at: number, text = 'do it'): LogRow => ({ kind: 'prompt', at, text, automatic: false })
/** A message Claude Code writes itself, such as "your response was cut off" or a background task notice. */
export const automatic = (at: number, text = 'continue'): LogRow => ({ kind: 'prompt', at, text, automatic: true })
export const results = (at: number, ...ids: string[]): LogRow => ({ kind: 'tool-results', at, results: ids.map((id) => ({ id, isError: false })) })
export const response = (at: number, id: string, partial: Partial<Response> = {}): LogRow => ({
  kind: 'response', at, messageId: id, model: 'claude-opus-5-6', speed: 'standard', usage: { ...noTokens, output: 10 }, usageKnown: true,
  texts: [], toolUses: [], stopReason: 'tool_use', apiError: false, ...partial,
})
export const uses = (id: string, name = 'Bash', input: Record<string, unknown> = {}) => ({ toolUses: [{ id, name, input }] })

/** Whether links to files can be made here. On Windows that needs a right that not everyone has; links to folders (`junction`) work everywhere. */
export const canLink = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'links-'))
  try { symlinkSync(join(dir, 'a'), join(dir, 'b'), 'file'); return true } catch { return false } finally { rmSync(dir, { recursive: true, force: true }) }
})()

/** Windows has no such modes: there the user's own folder is what keeps others out. */
export const expectMode = (path: string, mode: number) => { if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(mode) }

/** Everything in a folder: names, bytes, and when each was written. The same twice means that nobody wrote there in between. */
export const everythingIn = (folder: string) => (readdirSync(folder, { recursive: true }) as string[]).sort().map((name) => {
  const { ino, mtimeMs, mode } = lstatSync(join(folder, name)), isFile = lstatSync(join(folder, name)).isFile()
  return [name, ino, mtimeMs, mode, isFile ? readFileSync(join(folder, name), 'hex') : '']
})
