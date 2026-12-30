import { chmod, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { APP_ID, HOME_VARIABLE } from './brand.js'
import { SIGNALS, type Signal } from './feedback.js'
import { readOrdinary, writePrivately } from './files.js'
import { isId } from './ids.js'
import { isObj } from './settings-shape.js'
import { STATUSES, type Status } from './status.js'
import type { TokenCounts } from './types.js'
import type { RoundSummary } from './usual.js'

/** What is kept about a run for history. Never holds prompts, commands or results. */
export interface RunSummary {
  id: string; sessionId: string; project: string; agentType: string; title: string; model?: string
  startedAt: number; endedAt: number; status: Status; tokens: TokenCounts; rounds: RoundSummary[]
  /** Problems seen in its calls, by call id. Missing in summaries from early versions. */
  signals?: { signal: Signal; callIds: string[] }[]
  /** Missing in summaries from early versions, when no other run of this agent says it either. */
  isBuiltIn?: boolean
  /** What the agent wrote would have prevented its trouble, in a run that got a note. `callIds` is the call of the note. */
  lesson?: { text: string; callIds: string[] }
}
/** Change times of the files a summary was made from. The last two are missing in summaries from early versions. */
export interface Changes { logChangedAt: number; metaChangedAt?: number; compactionsChangedAt?: number }
export interface SavedRun extends Changes { summary: RunSummary }

export const isCurrent = (saved: SavedRun | undefined, c: Changes): boolean =>
  saved?.summary.signals !== undefined && saved.summary.isBuiltIn !== undefined && saved.logChangedAt === c.logChangedAt && saved.metaChangedAt === c.metaChangedAt && saved.compactionsChangedAt === c.compactionsChangedAt

const VERSION = 1

const isIn = (list: readonly string[], v: unknown) => list.includes(v as string)
/** The furthest from 1970 that a date can be. */
const FURTHEST = 8.64e15
const isText = (v: unknown) => typeof v === 'string', isTime = (v: unknown) => typeof v === 'number' && Math.abs(v) <= FURTHEST, isAmount = (v: unknown) => Number.isFinite(v) && (v as number) >= 0
const allAre = (is: (v: unknown) => boolean, o: Record<string, unknown>, keys: string[]) => keys.every((k) => is(o[k]))
// A length of time can be below zero, when the clock was set back.
const isRound = (r: unknown) => isObj(r) && isText(r.agentType) && allAre(isTime, r, ['endedAt', 'durationMs']) && allAre(isAmount, r, ['toolCalls', 'tokens']) && isIn(STATUSES, r.status)
const areCalls = (ids: unknown) => Array.isArray(ids) && ids.every((c) => typeof c === 'string')
const isSignal = (s: unknown) => isObj(s) && isIn(SIGNALS, s.signal) && areCalls(s.callIds)
// One more than the 300 characters of a lesson, for the "…" of one that was cut.
const isLesson = (l: unknown) => isObj(l) && typeof l.text === 'string' && l.text.length > 0 && l.text.length <= 301 && areCalls(l.callIds)

/** Everything is checked, because one odd file would otherwise stop the whole app. A skipped one is made again if its log still exists. */
const isSummary = (s: unknown): s is RunSummary => isObj(s)
  && allAre(isText, s, ['id', 'sessionId', 'project', 'agentType', 'title']) && (s.model === undefined || typeof s.model === 'string')
  && (s.isBuiltIn === undefined || typeof s.isBuiltIn === 'boolean')
  && allAre(isTime, s, ['startedAt', 'endedAt']) && isIn(STATUSES, s.status)
  && isObj(s.tokens) && allAre(isAmount, s.tokens, ['input', 'output', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h'])
  && Array.isArray(s.rounds) && s.rounds.length > 0 && s.rounds.every(isRound)
  && (s.signals === undefined || (Array.isArray(s.signals) && s.signals.every(isSignal)))
  && (s.lesson === undefined || isLesson(s.lesson))

export const defaultDataDir = () => process.env[HOME_VARIABLE] || join(homedir(), `.${APP_ID}`)

/** One file per run, so several versions of the app can save at the same time. */
export class SummaryStore {
  private readonly dir: string
  constructor(dataDir: string) { this.dir = join(dataDir, 'summaries') }

  async load(): Promise<Map<string, SavedRun>> {
    // Titles and project paths are private to the user. Folders from early versions were readable by everyone.
    await chmod(this.dir, 0o700).catch(() => {})
    const sessions = await readdir(this.dir).catch(() => [])
    const files = (await Promise.all(sessions.map(async (s) =>
      (await readdir(join(this.dir, s)).catch(() => [])).filter((f) => f.endsWith('.json')).map((f) => join(this.dir, s, f))))).flat()
    const saved = await Promise.all(files.map(async (f) => {
      try {
        const { version, ...saved } = JSON.parse((await readOrdinary(f)).toString())
        if (version !== VERSION || !isSummary(saved.summary)) return null
        // Early versions saved an estimated price too. It is read past and goes no further.
        const { cost: _, ...summary } = saved.summary as RunSummary & { cost?: unknown }
        return { ...saved, summary } as SavedRun
      } catch { return null }
    }))
    return new Map(saved.filter((s) => s !== null).map((s) => [s.summary.id, s]))
  }

  async save(saved: SavedRun): Promise<void> {
    const { summary } = saved
    if (!isId(summary.sessionId) || !isId(summary.id)) throw new Error('These IDs can not be names of files')
    await writePrivately(join(this.dir, summary.sessionId, `${summary.id}.json`), JSON.stringify({ version: VERSION, ...saved }))
  }
}
