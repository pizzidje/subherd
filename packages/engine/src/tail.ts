import { open, stat } from 'node:fs/promises'
import { setImmediate as nextTurn } from 'node:timers/promises'

const CHUNK = 1024 * 1024
const NEWLINE = 10
/** Enough to hold the times and IDs in a log, so another file doesn't have the same bytes there. */
const REMEMBERED = 256
/** No line of Claude Code is anywhere near this. */
export const LONGEST_LINE = 50 * 1024 * 1024

export interface TailHandlers { onLine(line: string): void; onReset(): void }

/** Reads a growing text file, delivering each complete line once. */
export class FileTail {
  private offset = 0
  /** Bytes of the last, still unfinished line. Kept as bytes so split characters survive. */
  private partial: Buffer[] = []
  /** How long that line is so far. One that is too long isn't kept, and the next line counts again. */
  private length = 0
  /** The last bytes before `offset`. A file that has others there is a new one, even if it is longer. */
  private before: Buffer = Buffer.alloc(0)
  private running?: Promise<void>
  private again = false
  /** True when the last read didn't work, for example because the file was locked. */
  failed = false

  constructor(readonly path: string, private readonly handlers: TailHandlers) {}

  /** Resolves once everything written before this call has been delivered. */
  read(): Promise<void> {
    if (this.running) { this.again = true; return this.running }
    this.running = this.run().finally(() => { this.running = undefined })
    return this.running
  }

  private async run(): Promise<void> {
    do {
      this.again = false
      await this.readNew()
    } while (this.again)
  }

  private async readNew(): Promise<void> {
    let file
    this.failed = true
    // Opening a named pipe would wait for somebody to write.
    try { if (!(await stat(this.path)).isFile()) return; file = await open(this.path, 'r') } catch { return }
    try {
      const { size } = await file.stat()
      if (size < this.offset) this.startAgain()
      while (this.offset < size) {
        const known = this.before.length
        const { bytesRead, buffer } = await file.read(Buffer.allocUnsafe(known + Math.min(CHUNK, size - this.offset)), 0, null, this.offset - known)
        const read = buffer.subarray(0, bytesRead)
        if (!read.subarray(0, known).equals(this.before)) { this.startAgain(); continue }
        if (bytesRead === known) break
        this.offset += bytesRead - known
        // A copy, because a part keeps the whole buffer in memory.
        this.before = Buffer.from(read.subarray(-REMEMBERED))
        this.split(read.subarray(known))
        await nextTurn()
      }
      this.failed = false
    } catch {
      // The file can vanish or be locked between two reads; the next read picks up from here.
    } finally {
      await file.close().catch(() => {})
    }
  }

  private startAgain(): void {
    this.offset = 0
    this.partial = []
    this.length = 0
    this.before = Buffer.alloc(0)
    this.handlers.onReset()
  }

  private split(chunk: Buffer): void {
    let start = 0
    for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
      const piece = chunk.subarray(start, end)
      const line = this.partial.length ? Buffer.concat([...this.partial, piece]) : piece
      const isTooLong = this.length > LONGEST_LINE
      this.partial = []
      this.length = 0
      start = end + 1
      if (!isTooLong) this.handlers.onLine(line.toString('utf8'))
    }
    this.length += chunk.length - start
    if (this.length > LONGEST_LINE) this.partial = []
    else if (start < chunk.length) this.partial.push(chunk.subarray(start))
  }
}
