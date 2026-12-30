import { claudeFolders, whyRefused } from './data-folder.js'
import { watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { CompactionLog } from './compactions.js'
import { RunningTotal } from './totals.js'
import { defaultClaudeDir, discover, readCwd, type FoundSession } from './discover.js'
import { detailsFromSummary, detailsOf, type NestedRun, type RunDetails } from './details.js'
import { LiveLog, LiveRun } from './live-run.js'
import { getProgress, isOver, openCall, type RunMeta, type Status } from './status.js'
import { defaultDataDir, isCurrent, SummaryStore, type RunSummary, type SavedRun } from './summaries.js'
import { addTokens, NO_TOKENS } from './tokens.js'
import { sumTokens, type RunTracker } from './tracker.js'
import type { Round, TokenCounts, ToolCall } from './types.js'
import { usualUse, type Usual } from './usual.js'

export interface RunState {
  id: string; sessionId: string; parentRunId?: string; meta: RunMeta; status: Status; progress: number | null
  round: Round; roundCount: number; openCall?: ToolCall; tokens: TokenCounts; roundTokens: TokenCounts; usual: Usual | null
}
export interface SessionState {
  id: string; lastActivityAt: number; ownTokens: TokenCounts; totalTokens: TokenCounts; runs: RunState[]
}
export interface ProjectState { path: string; name: string; sessions: SessionState[] }
export interface EngineState {
  projects: ProjectState[]; problems: string[]
  /** What subagents used since midnight. Parent sessions are left out, because their logs miss too much. */
  today: { tokens: TokenCounts }
  /** Whether any run, live or saved, had a checklist. */
  checklistSeen: boolean
}
export interface Engine {
  start(): Promise<void>
  stop(): Promise<void>
  getState(): EngineState
  getRounds(runId: string): Round[]
  /** Everything about one run, read from its log again when it isn't in the live view. Null for an unknown run. `find` names calls that must be included. */
  getDetails(runId: string, find?: string[]): Promise<RunDetails | null>
  onChange(listener: (state: EngineState) => void): () => void
  /** Reads runs that aren't in the live view, one at a time, and returns every known run, newest first. */
  loadHistory(): Promise<RunSummary[]>
  /** The runs saved so far, without reading anything. The same list until something is saved. */
  getSummaries(): RunSummary[]
}

const HOUR = 3_600_000
const LIVE_FOR = 24 * HOUR
const ACTIVE_FOR = HOUR
const LOOK_EVERY = 500
/** One look in this many covers every active agent, whatever the system reported. */
const LOOKS_PER_FULL_LOOK = 4
const CHECK_TIME_EVERY = 1_000
const RESCAN_EVERY = 5_000
const RESCAN_AFTER_EVENT = 50
/** macOS may never report a change made in the first milliseconds of watching. This leaves room for a busy computer. */
const RESCAN_AFTER_WATCHING = 250
const UPDATE_EVERY = 250

/** Adds up several growing logs. Counts each message once, even when it appears in more than one of them. */
class Tally {
  total = new RunningTotal()
  private readonly seen = new Set<string>()
  /** How far each log has been added. */
  private readonly counted = new Map<LiveLog, { tracker: RunTracker; uses: number }>()

  update(logs: LiveLog[], since = -Infinity): RunningTotal {
    // A log that was started over takes its old responses with it, so everything is counted again.
    if (logs.some((l) => (this.counted.get(l)?.tracker ?? l.tracker) !== l.tracker)) {
      this.total = new RunningTotal()
      this.seen.clear()
      this.counted.clear()
    }
    for (const log of logs) {
      const { uses } = log.tracker
      for (const use of uses.slice(this.counted.get(log)?.uses ?? 0)) {
        if (use.at < since || (use.messageId && this.seen.has(use.messageId))) continue
        this.seen.add(use.messageId)
        this.total.add(use)
      }
      this.counted.set(log, { tracker: log.tracker, uses: uses.length })
    }
    return this.total
  }
}

class LiveSession {
  main?: LiveLog
  mainChangedAt = 0
  compactions?: CompactionLog
  compactionsChangedAt = 0
  readonly runs = new Map<string, LiveRun>()
  private readonly all = new Tally()
  private today = { since: 0, tally: new Tally() }

  constructor(readonly id: string, readonly projectDir: string) {}

  get runLogs(): LiveLog[] { return [...this.runs.values()].map((r) => r.log) }
  get logs(): LiveLog[] { return this.main ? [this.main, ...this.runLogs] : this.runLogs }
  get path(): string { return this.logs.map((l) => l.tracker.cwd).find(Boolean) ?? this.projectDir }

  getTotals(): { own: TokenCounts; total: TokenCounts } {
    return { own: this.main?.getTotals().tokens ?? NO_TOKENS, total: this.all.update(this.logs).tokens }
  }

  getToday(since: number): RunningTotal {
    if (this.today.since !== since) this.today = { since, tally: new Tally() }
    return this.today.tally.update(this.runLogs, since)
  }
}

class LiveEngine implements Engine {
  private readonly sessions = new Map<string, LiveSession>()
  private readonly listeners = new Set<(s: EngineState) => void>()
  private readonly store: SummaryStore
  private saved = new Map<string, SavedRun>()
  private savedVersion = 0
  private usualCache = new Map<string, { version: number; usual: Usual | null }>()
  private timers: NodeJS.Timeout[] = []
  private watcher?: FSWatcher
  private rescanSoon?: NodeJS.Timeout
  private rescanOnce?: NodeJS.Timeout
  private updateSoon?: NodeJS.Timeout
  private lastUpdate = 0
  private scanning?: Promise<void>
  private readonly work = new Set<Promise<unknown>>()
  private statuses = ''
  private running = false
  private starting: Promise<void> = Promise.resolve()
  private startNumber = 0
  private scanAgain = false
  /** What the system reported since the last look. Kept when the engine stops, so that a new start still reads it. */
  private readonly reported = new Set<LiveLog>()
  private looks = 0

  constructor(private readonly claudeDir: string, private readonly dataDir: string, private readonly now: () => number) { this.store = new SummaryStore(dataDir) }

  async start(): Promise<void> {
    if (!this.running) {
      const why = whyRefused(this.dataDir, [this.claudeDir, ...claudeFolders()])
      if (why !== undefined) throw new Error(why)
      this.running = true
      this.starting = this.begin(++this.startNumber)
    }
    return this.starting
  }

  /** Gives up after any wait during which the engine was stopped, even if it was started again since. */
  private async begin(number: number): Promise<void> {
    const saved = await this.store.load()
    if (number !== this.startNumber) return
    this.saved = saved
    this.savedVersion++
    await this.scan()
    if (number !== this.startNumber) return
    this.statuses = this.statusKey()
    this.watchFiles()
    // Catches agents that appeared after the first scan passed their folder but before watching began.
    this.track(this.scan())
    this.timers = [
      setInterval(() => this.track(this.look()), LOOK_EVERY),
      setInterval(() => this.track(this.scan()), RESCAN_EVERY),
      setInterval(() => this.checkTime(), CHECK_TIME_EVERY),
    ]
  }

  async stop(): Promise<void> {
    this.running = false
    this.startNumber++
    this.timers.forEach(clearInterval)
    this.timers = []
    clearTimeout(this.rescanSoon)
    clearTimeout(this.rescanOnce)
    clearTimeout(this.updateSoon)
    this.rescanSoon = this.updateSoon = undefined
    this.watcher?.close()
    this.watcher = undefined
    await Promise.allSettled([this.starting, ...this.work])
  }

  onChange(listener: (s: EngineState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getRounds(runId: string): Round[] {
    for (const s of this.sessions.values()) {
      const run = s.runs.get(runId)
      if (run) return run.log.tracker.rounds
    }
    return []
  }

  getState(): EngineState {
    const projects = new Map<string, ProjectState>()
    const problems: string[] = []
    for (const session of this.sessions.values()) {
      for (const log of session.logs) if (log.unreadable) problems.push(`Session ${session.id}: can't read this log format`)
      for (const log of session.logs) if (log.usageUnknown) problems.push(`Session ${session.id}: can't read some token counts, so totals are too low`)
      const state = this.sessionState(session)
      if (!state) continue
      const { path } = session
      const project = projects.get(path) ?? { path, name: path.split(/[\\/]/).filter(Boolean).at(-1) ?? path, sessions: [] }
      project.sessions.push(state)
      projects.set(path, project)
    }
    const newest = (p: ProjectState) => p.sessions[0]!.lastActivityAt
    for (const p of projects.values()) p.sessions.sort((a, b) => b.lastActivityAt - a.lastActivityAt)
    return { projects: [...projects.values()].sort((a, b) => newest(b) - newest(a)), problems: [...new Set(problems)], today: this.today(), checklistSeen: this.sawChecklist() }
  }

  private checklistSeen = false
  private checkedVersion = -1
  private sawChecklist(): boolean {
    if (this.checklistSeen) return true
    const live = [...this.sessions.values()].some((s) => s.runLogs.some((l) => l.tracker.rounds.some((r) => r.checklist)))
    const saved = this.checkedVersion !== this.savedVersion && [...this.saved.values()].some((s) => s.summary.rounds.some((r) => r.checklist))
    this.checkedVersion = this.savedVersion
    return (this.checklistSeen = live || saved)
  }

  private today(): EngineState['today'] {
    const midnight = new Date(this.now()).setHours(0, 0, 0, 0)
    let tokens = NO_TOKENS
    for (const s of this.sessions.values()) tokens = addTokens(tokens, s.getToday(midnight).tokens)
    return { tokens }
  }

  private summaries: { version: number; list: RunSummary[] } = { version: -1, list: [] }
  getSummaries(): RunSummary[] {
    if (this.summaries.version !== this.savedVersion) {
      const all = [...this.saved.values()].map((s) => s.summary), builtIn = new Set(all.filter((s) => s.isBuiltIn).map((s) => s.agentType))
      // One from an early version, whose log is gone, goes by the other runs of that agent.
      this.summaries = { version: this.savedVersion, list: all.map((s) => (s.isBuiltIn === undefined && builtIn.has(s.agentType) ? { ...s, isBuiltIn: true } : s)) }
    }
    return this.summaries.list
  }

  async getDetails(runId: string, find?: string[]): Promise<RunDetails | null> {
    const now = this.now()
    for (const s of this.sessions.values()) {
      const run = s.runs.get(runId)
      if (!run) continue
      return detailsOf(run, s.path, nestedIn([...s.runs.values()], runId, now), now, find)
    }
    return await this.readDetails(runId, find) ?? (this.saved.has(runId) ? detailsFromSummary(this.saved.get(runId)!.summary) : null)
  }

  private async readDetails(runId: string, find?: string[]): Promise<RunDetails | null> {
    const found = await this.readRun(runId)
    if (!found) return null
    const now = this.now()
    return detailsOf(found.run, found.project, nestedIn(found.children, runId, now), now, find)
  }

  /** Reads a run that isn't in the live view. */
  private async readRun(runId: string): Promise<{ run: LiveRun; children: LiveRun[]; project: string } | null> {
    const session = (await discover(this.claudeDir)).find((s) => s.runs.some((r) => r.id === runId))
    if (!session) return null
    const runs = await Promise.all(session.runs.map(async (found) => {
      const run = new LiveRun(found.id, session.id, found.metaPath, found.log.path)
      await run.update(found)
      return run
    }))
    const run = runs.find((r) => r.id === runId)!
    const children = runs.filter((r) => r.meta.parentAgentId === runId)
    await Promise.all([run, ...children].map((r) => r.log.read()))
    const compactions = new CompactionLog(session.compactions.path)
    await compactions.read()
    compactions.assign([run.log])
    const project = (session.mainLog && await readCwd(session.mainLog.path)) ?? run.log.tracker.cwd ?? session.projectDir
    return { run, children, project }
  }

  async loadHistory(): Promise<RunSummary[]> {
    const task = this.readHistory()
    this.track(task)
    return task
  }

  private async readHistory(): Promise<RunSummary[]> {
    for (const session of await discover(this.claudeDir)) {
      if (this.sessions.has(keyOf(session))) continue
      const compactions = new CompactionLog(session.compactions.path)
      await compactions.read()
      let project: string | undefined
      for (const found of session.runs) {
        if (!this.running) break
        const changes = { logChangedAt: found.log.changedAt, metaChangedAt: found.metaChangedAt, compactionsChangedAt: session.compactions.changedAt }
        if (isCurrent(this.saved.get(found.id), changes)) continue
        const run = new LiveRun(found.id, session.id, found.metaPath, found.log.path)
        await run.update(found)
        run.compactionsChangedAt = session.compactions.changedAt
        await run.log.read()
        compactions.assign([run.log])
        project ??= session.mainLog && await readCwd(session.mainLog.path)
        await this.save(run, project ?? run.log.tracker.cwd ?? session.projectDir)
      }
    }
    const live = [...this.sessions.values()].flatMap((s) => [...s.runs.values()].map((r) => r.summary(s.path, this.now())))
    const all = new Map([...this.saved.values()].map((s) => [s.summary.id, s.summary]))
    for (const s of live) if (s) all.set(s.id, s)
    return [...all.values()].sort((a, b) => b.endedAt - a.endedAt)
  }

  private sessionState(session: LiveSession): SessionState | null {
    const now = this.now()
    const runs = [...session.runs.values()].flatMap((run): RunState[] => {
      const { rounds } = run.log.tracker
      const round = rounds.at(-1)
      const status = run.status(now)
      if (!round || !status) return []
      const { tokens } = run.getTotals()
      return [{
        id: run.id, sessionId: session.id, parentRunId: run.meta.parentAgentId, meta: run.meta, status, progress: getProgress(round, status),
        round, roundCount: rounds.length, openCall: openCall(round), tokens, roundTokens: rounds.length === 1 ? tokens : sumTokens([round]),
        usual: this.usual(run.meta.agentType),
      }]
    })
    const lastActivityAt = Math.max(0, ...session.logs.map((l) => l.tracker.rounds.at(-1)?.lastActivityAt ?? 0))
    if (!lastActivityAt) return null
    const { own, total } = session.getTotals()
    return { id: session.id, lastActivityAt, ownTokens: own, totalTokens: total, runs }
  }

  private usual(agentType: string): Usual | null {
    const cached = this.usualCache.get(agentType)
    if (cached?.version === this.savedVersion) return cached.usual
    const usual = usualUse([...this.saved.values()].flatMap((s) => s.summary.rounds), agentType)
    this.usualCache.set(agentType, { version: this.savedVersion, usual })
    return usual
  }

  private scan(): Promise<void> {
    // Something may have changed in a part that the scan in progress has already passed.
    if (this.scanning) this.scanAgain = true
    else this.scanning = this.scanUntilCurrent().finally(() => { this.scanning = undefined })
    return this.scanning!
  }

  private async scanUntilCurrent(): Promise<void> {
    do {
      this.scanAgain = false
      await this.scanNow()
    } while (this.scanAgain && this.running)
  }

  private async scanNow(): Promise<void> {
    const oldest = this.now() - LIVE_FOR
    const found = (await discover(this.claudeDir)).filter((s) => s.changedAt >= oldest)
    const keys = new Set(found.map(keyOf))
    let changed = false
    for (const key of this.sessions.keys()) if (!keys.has(key)) { this.sessions.delete(key); changed = true }
    for (const f of found) changed = (await this.updateSession(f)) || changed
    if (changed) this.changed()
  }

  private async updateSession(found: FoundSession): Promise<boolean> {
    const key = keyOf(found)
    const session = this.sessions.get(key) ?? new LiveSession(found.id, found.projectDir)
    const reads: Promise<void>[] = []
    let metaChanged = false
    if (found.mainLog && found.mainLog.changedAt !== session.mainChangedAt) {
      session.main ??= new LiveLog(found.mainLog.path)
      session.mainChangedAt = found.mainLog.changedAt
      reads.push(session.main.read())
    }
    for (const f of found.runs) {
      const run = session.runs.get(f.id) ?? new LiveRun(f.id, found.id, f.metaPath, f.log.path)
      const logIsNew = run.logChangedAt !== f.log.changedAt
      metaChanged ||= run.metaChangedAt !== f.metaChangedAt
      await run.update(f)
      run.compactionsChangedAt = found.compactions.changedAt
      session.runs.set(f.id, run)
      if (logIsNew) reads.push(run.log.read())
    }
    if (found.compactions.changedAt !== session.compactionsChangedAt) {
      session.compactions ??= new CompactionLog(found.compactions.path)
      session.compactionsChangedAt = found.compactions.changedAt
      reads.push(session.compactions.read())
    }
    await Promise.all(reads)
    session.compactions?.assign(session.logs)
    this.sessions.set(key, session)
    if (reads.length || metaChanged) await this.saveOver(session)
    return reads.length > 0 || metaChanged
  }

  /**
   * Reads what the system reported, all at once, because opening files costs more than reading them. Its reports can be late or
   * missing, so now and then, and always while it isn't watching, this covers every agent still at work. Scans notice the rest.
   */
  private async look(): Promise<void> {
    const isFull = this.looks++ % LOOKS_PER_FULL_LOOK === 0 || !this.watcher
    const failed = [...this.sessions.values()].flatMap((s) => s.logs).filter((l) => l.failed)
    const logs = new Set([...this.reported, ...failed, ...(isFull ? this.activeLogs() : [])])
    this.reported.clear()
    await this.readLogs([...logs])
  }

  private activeLogs(): LiveLog[] {
    const now = this.now()
    return [...this.sessions.values()]
      .flatMap((s) => [...(s.main ? [s.main] : []), ...[...s.runs.values()].filter((r) => !isOver(r.status(now))).map((r) => r.log)])
      .filter((l) => (l.tracker.rounds.at(-1)?.lastActivityAt ?? 0) >= now - ACTIVE_FOR)
  }

  private async readLogs(logs: LiveLog[]): Promise<void> {
    const before = logs.map((l) => l.version)
    await Promise.all(logs.map((l) => l.read()))
    if (logs.some((l, i) => l.version !== before[i])) this.changed()
  }

  private watchFiles(): void {
    const root = join(this.claudeDir, 'projects')
    try {
      this.watcher = watch(root, { recursive: true }, (_event, name) => {
        const path = name ? join(root, name.toString()) : ''
        const log = path.endsWith('.jsonl') && [...this.sessions.values()].flatMap((s) => s.logs).find((l) => l.path === path)
        // A new agent shows as soon as it has a line.
        if (log && !log.tracker.rounds.length) this.track(this.readLogs([log]))
        else if (log) this.reported.add(log)
        else this.rescanSoon ??= setTimeout(() => { this.rescanSoon = undefined; this.track(this.scan()) }, RESCAN_AFTER_EVENT)
      })
      this.watcher.on('error', () => { clearTimeout(this.rescanOnce); this.watcher?.close(); this.watcher = undefined })
      this.rescanOnce = setTimeout(() => this.track(this.scan()), RESCAN_AFTER_WATCHING)
    } catch {
      // The folder may not exist yet, or the system can't watch it. The timers still find changes.
    }
  }

  private checkTime(): void {
    if (!this.watcher) {
      this.watchFiles()
      if (this.watcher) this.track(this.scan())
    }
    if (this.statusKey() !== this.statuses) {
      this.changed()
      this.track(Promise.all([...this.sessions.values()].map((s) => this.saveOver(s))))
    }
  }

  private statusKey(): string {
    const now = this.now()
    return [...this.sessions.values()].flatMap((s) => [...s.runs.values()].map((r) => `${r.id}:${r.status(now)}`)).join()
  }

  private changed(): void {
    if (!this.running || this.updateSoon) return
    this.updateSoon = setTimeout(() => {
      this.updateSoon = undefined
      this.lastUpdate = Date.now()
      this.statuses = this.statusKey()
      if (!this.listeners.size) return
      const state = this.getState()
      for (const listener of this.listeners) listener(state)
    }, Math.max(0, this.lastUpdate + UPDATE_EVERY - Date.now()))
  }

  private async saveOver(session: LiveSession): Promise<void> {
    for (const run of session.runs.values()) {
      const old = this.saved.get(run.id)
      const status = run.status(this.now())
      if (isOver(status) && (!isCurrent(old, run.changes) || old?.summary.status !== status)) await this.save(run, session.path)
    }
  }

  private async save(run: LiveRun, project: string): Promise<void> {
    const summary = run.summary(project, this.now())
    if (!summary) return
    const saved = { ...run.changes, summary }
    this.saved.set(run.id, saved)
    this.savedVersion++
    // History is a convenience: a full or read-only disk must not stop the live view.
    await this.store.save(saved).catch(() => {})
  }

  private track(task: Promise<unknown>): void {
    const settled = task.catch(() => {}).finally(() => this.work.delete(settled))
    this.work.add(settled)
  }
}

function nestedIn(runs: LiveRun[], parentId: string, now: number): NestedRun[] {
  return runs.filter((r) => r.meta.parentAgentId === parentId).flatMap((r) => {
    const status = r.status(now)
    return status ? [{ id: r.id, agentType: r.meta.agentType, title: r.meta.description, status }] : []
  })
}

const keyOf = (s: FoundSession) => join(s.projectDir, s.id)

export function createEngine(o: { claudeDir?: string; dataDir?: string; now?: () => number } = {}): Engine {
  return new LiveEngine(o.claudeDir ?? defaultClaudeDir(), o.dataDir ?? defaultDataDir(), o.now ?? Date.now)
}
