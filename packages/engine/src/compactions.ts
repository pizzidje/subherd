import { readUsage } from './rows.js'
import { FileTail } from './tail.js'
import type { ResponseUse } from './types.js'

/** A call that shortened a long conversation. Claude Code keeps these out of the agent's own log. */
export interface Compaction {
  /** ID of the first message it summarised, which shows whose conversation it was. */
  from: string
  use: ResponseUse
}

interface Request { model: string; from: string }

/** Reads `model-calls/calls.jsonl.record`: a request row, then its text, then an answer row, linked by parent IDs. */
export class CompactionReader {
  readonly found: Compaction[] = []
  private readonly requests = new Map<string, Request>()

  push(line: string): void {
    let row
    try { row = JSON.parse(line) } catch { return }
    if (typeof row?.uuid !== 'string') return
    const { sent, came } = row.attachment ?? {}
    const from = sent?.from?.runs?.[0]?.first
    const request = typeof from === 'string' && typeof sent.model === 'string' ? { model: sent.model, from } : this.requests.get(row.parentUuid)
    if (!request) return
    this.requests.set(row.uuid, request)
    const at = Date.parse(row.timestamp)
    if (!came?.usage || typeof came.requestId !== 'string' || Number.isNaN(at)) return
    const { speed } = came.usage
    this.found.push({
      from: request.from,
      use: { messageId: came.requestId, at, model: request.model, speed: typeof speed === 'string' ? speed : 'standard', usage: readUsage(came.usage) },
    })
  }
}

/** Follows a session's compaction file and hands each call to the log it belongs to. */
export class CompactionLog {
  private readonly reader = new CompactionReader()
  private readonly tail: FileTail
  constructor(path: string) { this.tail = new FileTail(path, { onLine: (l) => this.reader.push(l), onReset: () => {} }) }

  read(): Promise<void> { return this.tail.read() }

  assign(logs: { addCompaction(c: Compaction): boolean }[]): void {
    // Calls whose log isn't known yet wait for the next round.
    const waiting = this.reader.found.filter((c) => !logs.some((l) => l.addCompaction(c)))
    this.reader.found.splice(0, Infinity, ...waiting)
  }
}
