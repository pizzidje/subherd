import { appendFileSync, createWriteStream, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { open, type FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FileTail, LONGEST_LINE } from '../src/tail.js'

/** The real one, but a test can step in. */
vi.mock('node:fs/promises', async (original) => { const real = await original<typeof import('node:fs/promises')>(); return { ...real, open: vi.fn(real.open) } })
/** Does something with the next file that is opened. */
const withNext = (change: (file: FileHandle) => void) => { const real = vi.mocked(open).getMockImplementation()!; vi.mocked(open).mockImplementationOnce(async (...args) => { const file = await real(...args); change(file); return file }) }

let dir: string, file: string, lines: string[], resets: number, tail: FileTail
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tail-')); file = join(dir, 'log.jsonl'); lines = []; resets = 0
  tail = new FileTail(file, { onLine: (l) => lines.push(l), onReset: () => { resets++; lines = [] } })
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('delivers only what is new', async () => {
  writeFileSync(file, 'a\nb\n'); await tail.read(); expect(lines).toEqual(['a', 'b'])
  appendFileSync(file, 'c\n'); await tail.read(); expect(lines).toEqual(['a', 'b', 'c'])
  await tail.read(); expect(lines).toHaveLength(3)
})
test('holds back half a line until it is complete', async () => {
  writeFileSync(file, 'a\nhal'); await tail.read(); expect(lines).toEqual(['a'])
  appendFileSync(file, 'f\n'); await tail.read(); expect(lines).toEqual(['a', 'half'])
})
test('keeps a character that is split between two writes intact', async () => {
  const bytes = Buffer.from('é\n')
  writeFileSync(file, bytes.subarray(0, 1)); await tail.read()
  appendFileSync(file, bytes.subarray(1)); await tail.read(); expect(lines).toEqual(['é'])
})
test('starts again when the file shrinks', async () => {
  writeFileSync(file, 'long line\nmore\n'); await tail.read()
  truncateSync(file, 0); appendFileSync(file, 'x\n'); await tail.read()
  expect(resets).toBe(1); expect(lines).toEqual(['x'])
})
describe.each<[string, (text: string) => void]>([
  ['cut to nothing and written again', (text) => { truncateSync(file, 0); appendFileSync(file, text) }],
  ['deleted and made again', (text) => { rmSync(file); writeFileSync(file, text) }],
  ['replaced in one write', (text) => writeFileSync(file, text)],
])('a file that is %s, and is longer than before when it is read', (_how, replace) => {
  test.each<[string, string | Buffer]>([
    ['a few bytes', 'a\n'], ['many lines', 'an old line\n'.repeat(500)], ['half a line at the end', `${'an old line\n'.repeat(50)}{"half`], ['only half a line', '{"half'], ['half a character at the end', Buffer.from(`${'è\n'.repeat(300)}é`).subarray(0, -1)],
  ])('starts again after %s', async (_what, before) => {
    writeFileSync(file, before); await tail.read(); resets = 0
    const after = Array.from({ length: 800 }, (_, i) => `new line ${i}`); replace(`${after.join('\n')}\n`); await tail.read()
    expect(lines).toEqual(after); expect(resets).toBe(1)
    appendFileSync(file, 'and on\n'); await tail.read(); expect(lines).toEqual([...after, 'and on']); expect(resets).toBe(1)
  })
})
test('a new file is noticed even when its bytes are the same where the last short write was', async () => {
  writeFileSync(file, 'old'); await tail.read(); appendFileSync(file, '\n'); await tail.read(); expect(lines).toEqual(['old'])
  writeFileSync(file, 'new\nmore\n'); await tail.read(); expect(lines).toEqual(['new', 'more'])
})
test('normal growth never starts again, however it is cut into pieces, and takes one read each time', async () => {
  const text = Buffer.from(Array.from({ length: 400 }, (_, i) => `${i} é日🦊 ${'x'.repeat((i * 37) % 700)}`).join('\n') + '\n')
  const reads: number[] = []
  for (let at = 0, i = 0; at < text.length; i++) {
    const size = [1, 2, 3, 255, 256, 257, 1_000][i % 7]!; appendFileSync(file, text.subarray(at, at + size)); at += size
    let n = 0; withNext((f) => { const read = f.read.bind(f) as (...a: unknown[]) => unknown; f.read = ((...a: unknown[]) => { n++; return read(...a) }) as typeof f.read }); await tail.read(); reads.push(n)
  }
  expect(lines.join('\n')).toBe(text.toString().trimEnd()); expect(resets).toBe(0); expect(new Set(reads)).toEqual(new Set([1]))
  const long = 'y'.repeat(3_000_000); appendFileSync(file, `${long}\nz\n`); await tail.read(); expect(lines.slice(-2)).toEqual([long, 'z']); expect(resets).toBe(0)
})
test.each<[string, string, number]>([['longer', 'new line\n'.repeat(900), 900], ['shorter', 'new line\n', 1], ['empty', '', 0]])('a file that becomes a %s one between the look at its size and the read is followed as the new one', async (_what, text, count) => {
  for (const before of ['', 'an old line\n'.repeat(100)]) {
    writeFileSync(file, before); tail = new FileTail(file, { onLine: (l) => lines.push(l), onReset: () => { lines = [] } }); lines = []; await tail.read(); appendFileSync(file, 'an old line\n'.repeat(100))
    withNext((f) => { const stat = f.stat.bind(f); f.stat = (async () => { const s = await stat(); writeFileSync(file, text); return s }) as typeof f.stat })
    await tail.read(); appendFileSync(file, 'and on\n'); await tail.read(); expect(lines).toEqual([...Array<string>(count).fill('new line'), 'and on'])
  }
})
test('a missing file is fine and works once it exists', async () => {
  await tail.read(); expect(lines).toEqual([])
  writeFileSync(file, 'a\n'); await tail.read(); expect(lines).toEqual(['a'])
})
test('overlapping reads deliver each line once, including lines added in between', async () => {
  writeFileSync(file, 'a\n'); const first = tail.read(); appendFileSync(file, 'b\n')
  await Promise.all([first, tail.read(), tail.read()]); expect(lines).toEqual(['a', 'b'])
})
test('a 70 MB log is read completely without freezing', async () => {
  const out = createWriteStream(file)
  const chunk = `${JSON.stringify({ text: 'x'.repeat(980) })}\n`.repeat(1000)
  for (let i = 0; i < 70; i++) if (!out.write(chunk)) await once(out, 'drain')
  out.end(); await once(out, 'close')
  let count = 0, worst = 0, last = performance.now()
  const timer = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n }, 10)
  await new FileTail(file, { onLine: () => count++, onReset: () => {} }).read()
  clearInterval(timer)
  expect(count).toBe(70_000); expect(worst).toBeLessThan(110)
}, 30_000)
test('a line that is far too long is dropped, however it ends, and the next one counts', async () => {
  const long = Buffer.alloc(LONGEST_LINE + 1, 'x'); writeFileSync(file, 'a\n'); appendFileSync(file, long); await tail.read(); expect(lines).toEqual(['a'])
  const kept = () => (tail as unknown as { partial: Buffer[] }).partial.reduce((n, b) => n + b.length, 0); expect(kept()).toBe(0)
  appendFileSync(file, 'its end\nb\n'); await tail.read(); expect(lines).toEqual(['a', 'b']); expect(kept()).toBe(0)
  appendFileSync(file, Buffer.concat([long.subarray(1), Buffer.from('\nc\n')])); await tail.read(); expect(lines.map((l) => l.length)).toEqual([1, 1, LONGEST_LINE, 1])
}, 30_000)
