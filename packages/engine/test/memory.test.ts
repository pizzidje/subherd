import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { LiveLog } from '../src/live-run.js'

test('a long log is not kept in memory after reading it', async () => {
  setFlagsFromString('--expose-gc'); const gc = runInNewContext('gc') as () => void
  const used = () => { gc(); const m = process.memoryUsage(); return m.heapUsed + m.external }
  const before = used()
  const dir = mkdtempSync(join(tmpdir(), 'memory-'))
  for (let i = 0; i < 300; i++) appendFileSync(join(dir, 'log.jsonl'), `${JSON.stringify({ type: 'attachment', text: 'x'.repeat(100_000), uuid: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}` })}\n`)
  const log = new LiveLog(join(dir, 'log.jsonl')); await log.read()
  const kept = used() - before
  rmSync(dir, { recursive: true, force: true })
  expect(log.unreadable).toBe(true)
  expect(kept).toBeLessThan(10_000_000)
})
