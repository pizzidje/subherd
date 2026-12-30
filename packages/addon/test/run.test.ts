import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

// Claude Code is always missing here, so no session can start.
let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'trial-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const go = (folder: string) => spawnSync(process.execPath, [join(import.meta.dirname, '../trial/run.mjs'), folder], { encoding: 'utf8', env: { ...process.env, CLAUDE_BIN: join(dir, 'missing') } })

test('a folder with an earlier trial in it is refused, so old results are never counted again', () => {
  writeFileSync(join(dir, 'trial-1-starts.txt'), 'old')
  const { status, stdout } = go(dir)
  expect(status).toBe(1); expect(stdout).toMatch(/not empty/)
})
test('a missing Claude Code is not reported as being signed out', () => {
  const { status, stdout } = go(join(dir, 'new'))
  expect(status).toBe(1); expect(stdout).toMatch(/find Claude Code/)
})
