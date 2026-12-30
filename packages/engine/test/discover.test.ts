import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { discover, readMeta } from '../src/discover.js'
import { FakeClaude, user } from './fake-claude.js'

let fake: FakeClaude
beforeEach(() => { fake = new FakeClaude() })
afterEach(() => fake.remove())

test('finds agent logs with their meta files, and the session log', async () => {
  fake.add(fake.log('a1'), user('x')); fake.add(fake.mainLog, user('x'))
  writeFileSync(join(fake.subagents, 'notes.txt'), ''); writeFileSync(join(fake.subagents, 'journal.jsonl'), ''); mkdirSync(join(fake.subagents, 'agent-dir.jsonl'))
  const [s, ...rest] = await discover(fake.claudeDir)
  expect(rest).toEqual([])
  expect(s).toMatchObject({ id: 's1', mainLog: { path: fake.mainLog } })
  expect(s!.runs.map((r) => [r.id, r.log.path, r.metaPath])).toEqual([['a1', fake.log('a1'), fake.metaFile('a1')]])
  expect(s!.changedAt).toBeGreaterThan(Date.now() - 10_000)
})
test('a missing Claude folder is simply empty', async () => {
  expect(await discover(join(fake.root, 'nowhere'))).toEqual([])
})
test.each([['missing', undefined], ['empty', ''], ['half written', '{"agentType":"q'], ['not an object', '[]']])('a %s meta file gives an unknown agent', async (_n, body) => {
  if (body !== undefined) writeFileSync(fake.metaFile('a1'), body)
  expect(await readMeta(fake.metaFile('a1'))).toMatchObject({ agentType: 'unknown agent', isBuiltIn: false, finished: false, stoppedByUser: false })
})
test('reads a complete meta file', async () => {
  fake.meta('a1', { agentType: 'web-fetch', isBuiltIn: true, model: 'haiku', parentAgentId: 'a0', finished: true })
  expect(await readMeta(fake.metaFile('a1'))).toMatchObject({ agentType: 'web-fetch', isBuiltIn: true, description: 'Test things', model: 'haiku', parentAgentId: 'a0', finished: true, stoppedByUser: false })
})

test('a mark written in the same millisecond as the last activity is not seen as older', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'meta-')), file = join(dir, 'x.meta.json'), at = 1798380261347
  writeFileSync(file, '{}'); utimesSync(file, new Date(at), new Date(at))
  const { updatedAt } = await readMeta(file); rmSync(dir, { recursive: true })
  expect(updatedAt).toBe(at)
})
