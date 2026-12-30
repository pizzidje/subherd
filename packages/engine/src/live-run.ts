import type { Compaction } from './compactions.js'
import { RunningTotal } from './totals.js'
import { callSignals, MOST_CALLS } from './feedback.js'
import { readMeta, type FoundRun } from './discover.js'
import { parseRow } from './rows.js'
import { getStatus, type RunMeta, type Status } from './status.js'
import type { Changes, RunSummary } from './summaries.js'
import { FileTail } from './tail.js'
import { totalOf } from './tokens.js'
import { copyOf, RunTracker, sumTokens } from './tracker.js'
import type { ResponseUse, TokenCounts } from './types.js'

const UNREADABLE_AFTER = 20

/** One log file being followed: its rows, and whether it can be understood. */
export class LiveLog {
  tracker = new RunTracker()
  /** Goes up on every new row, so results can be cached until something changes. */
  version = 0
  private lines = 0
  private recognised = 0
  private total = new RunningTotal()
  private counted = 0
  private readonly tail: FileTail
  private readonly ids = new Set<string>()
  private readonly compactions: ResponseUse[] = []

  constructor(readonly path: string) {
    this.tail = new FileTail(path, {
      onLine: (line) => {
        this.lines++
        for (const [, id] of line.matchAll(/"uuid":"([^"]+)"/g)) this.ids.add(copyOf(id!))
        const row = parseRow(line)
        if (row) { this.recognised++; this.version++; this.tracker.push(row) }
      },
      onReset: () => { this.tracker = new RunTracker(); this.total = new RunningTotal(); this.lines = this.recognised = this.counted = 0; this.version++ },
    })
  }

  async read(): Promise<void> {
    await this.tail.read()
    this.countCompactions()
  }

  /** False when the compaction belongs to another log. */
  addCompaction({ from, use }: Compaction): boolean {
    if (!this.ids.has(from)) return false
    this.compactions.push(use)
    this.countCompactions()
    return true
  }

  private countCompactions(): void {
    for (const use of this.compactions) if (this.tracker.addUse(use)) this.version++
  }

  getTotals(): RunningTotal {
    const { uses } = this.tracker
    for (; this.counted < uses.length; this.counted++) this.total.add(uses[this.counted]!)
    return this.total
  }

  get failed(): boolean { return this.tail.failed }
  get unreadable(): boolean { return this.lines >= UNREADABLE_AFTER && this.recognised === 0 }
  get usageUnknown(): boolean { return this.getTotals().unknownUsage }
}

export class LiveRun {
  readonly log: LiveLog
  meta!: RunMeta
  metaChangedAt = -1
  logChangedAt = 0
  /** Belongs to the whole session: any of its agents may have been compacted. */
  compactionsChangedAt = 0

  constructor(readonly id: string, readonly sessionId: string, private readonly metaPath: string, logPath: string) { this.log = new LiveLog(logPath) }

  async update(found: FoundRun): Promise<void> {
    this.logChangedAt = found.log.changedAt
    if (found.metaChangedAt !== this.metaChangedAt) {
      this.meta = await readMeta(this.metaPath)
      this.metaChangedAt = found.metaChangedAt
    }
  }

  getTotals(): { tokens: TokenCounts } {
    return { tokens: this.log.getTotals().tokens }
  }

  /** When the files behind a summary last changed. Any difference means the summary is out of date. */
  get changes(): Changes { return { logChangedAt: this.logChangedAt, metaChangedAt: this.metaChangedAt, compactionsChangedAt: this.compactionsChangedAt } }

  status(now: number): Status | null {
    const round = this.log.tracker.rounds.at(-1)
    return round ? getStatus(round, this.meta, now) : null
  }

  private found?: { version: number; signals: NonNullable<RunSummary['signals']> }
  private signals(): NonNullable<RunSummary['signals']> {
    const { version, tracker } = this.log
    if (this.found?.version !== version) this.found = { version, signals: tracker.rounds.flatMap(callSignals).map(({ signal, callIds }) => ({ signal, callIds: callIds.slice(-MOST_CALLS) })) }
    return this.found.signals
  }

  /** The newest lesson written in or after the round that got a note. Without a note it could be anything that the agent had read. */
  private lesson(): Pick<RunSummary, 'lesson'> {
    const { rounds } = this.log.tracker
    const noted = rounds.findIndex((r) => r.note)
    const text = noted < 0 ? undefined : rounds.slice(noted).findLast((r) => r.lesson)?.lesson
    const callId = rounds[noted]?.note?.callId
    return text ? { lesson: { text, callIds: callId === undefined ? [] : [callId] } } : {}
  }

  summary(project: string, now: number): RunSummary | null {
    const { rounds } = this.log.tracker
    const status = this.status(now)
    if (!status) return null
    // The marks in the meta file are about the latest round only.
    const unmarked = { ...this.meta, finished: false, stoppedByUser: false }
    return {
      id: this.id, sessionId: this.sessionId, project, agentType: this.meta.agentType, isBuiltIn: this.meta.isBuiltIn, title: this.meta.description, model: this.meta.model,
      startedAt: rounds[0]!.startedAt, endedAt: rounds.at(-1)!.lastActivityAt, status, ...this.getTotals(),
      signals: this.signals(), ...this.lesson(),
      rounds: rounds.map((r) => ({
        agentType: this.meta.agentType, endedAt: r.closedAt ?? r.lastActivityAt, status: r === rounds.at(-1) ? status : getStatus(r, unmarked, now),
        toolCalls: r.toolCalls.length, durationMs: (r.closedAt ?? r.lastActivityAt) - r.startedAt, tokens: totalOf(sumTokens([r])), ...(r.checklist ? { checklist: true as const } : {}),
      })),
    }
  }
}
