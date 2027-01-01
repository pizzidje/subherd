import { stepOf, type StepOf } from './checklist.js'
import type { EngineState, RunState, SessionState } from './engine.js'
import type { FeedbackItem } from './feedback.js'
import type { Rated, Rating } from './ratings.js'
import { DEFAULT_SETTINGS, isHidden, limitOf, type Settings } from './settings-shape.js'
import { isOver, type Status } from './status.js'
import { totalOf } from './tokens.js'
import type { TokenCounts } from './types.js'
import { actionOf, activityOf, factsOf, shorten } from './words.js'

/** Everything a card shows. Small enough to send several times a second. */
export interface Card {
  id: string; sessionId: string; parentRunId?: string; agentType: string; isBuiltIn: boolean; title: string
  status: Status; over: boolean; progress: number | null; step: StepOf | null; planChanged: boolean
  activity: string; action: string | null; facts: string | null; openCall?: { name: string; startedAt: number }
  tokens: TokenCounts; roundTokens: TokenCounts; toolCalls: number; rounds: number
  /** The token limit this run has passed, if any. */
  overLimit: number | null
  /** The plugin stopped it there. */
  stoppedAtLimit: boolean
  /** The tokens that its work normally uses. Null as long as that isn't known. */
  usual: number | null
  /** The user's own thumb. */
  rating: Rating | null
  /** Times of the current round. */
  startedAt: number; endedAt: number | null
}
/** With built-in agents hidden, `finished` also has the newest of those. `finishedCount` counts only them and all others, so it is right once a screen has left them out. */
export interface BoardProject { path: string; name: string; /** Also those that have finished a moment ago: they are over. */ running: Card[]; finished: Card[]; finishedCount: number }
export interface Board {
  projects: BoardProject[]; /** Without those that are over. */ runningCount: number; today: { tokens: TokenCounts }; problems: string[]
  /** Whether to offer the add-on: Claude Code has no record of it, and no known run ever had a checklist. */
  offersAddon: boolean
  feedback: FeedbackItem[]
  /** Another number when open details are worth another look: a rating has changed, here or in another copy. Their run may have no card. */
  detailsAt: number
}

/** What the user chose, and what follows from it. */
export interface Extras { settings?: Settings; ratings?: Map<string, Rated>; feedback?: FeedbackItem[]; detailsAt?: number; hasAddon?: boolean; /** The runs that have finished a moment ago, and still show it in their place. */ finishing?: { has(runId: string): boolean } }

const FINISHED_SHOWN = 12
const FINISHED_FOR = 12 * 3_600_000

function toCard(run: RunState, { settings = DEFAULT_SETTINGS, ratings }: Extras): Card {
  const { round, status, meta } = run
  const limit = limitOf(settings, meta.agentType)
  const over = isOver(status)
  const action = actionOf(run)
  return {
    id: run.id, sessionId: run.sessionId, parentRunId: run.parentRunId, agentType: shorten(meta.agentType), isBuiltIn: meta.isBuiltIn, title: shorten(meta.description),
    status, over, progress: run.progress, step: stepOf(round.checklist, status), planChanged: round.checklist?.revised ?? false,
    activity: shorten(activityOf(run)), action: action && shorten(action), facts: factsOf(run), openCall: run.openCall && { name: shorten(run.openCall.name), startedAt: run.openCall.startedAt },
    tokens: run.tokens, roundTokens: run.roundTokens, toolCalls: round.toolCalls.length, rounds: run.roundCount,
    overLimit: limit !== null && totalOf(run.tokens) > limit ? limit : null, stoppedAtLimit: round.stoppedAtLimit === true,
    usual: run.usual?.tokens.median || null, rating: ratings?.get(run.id)?.rating ?? null,
    startedAt: round.startedAt, endedAt: over ? endOf(run) : null,
  }
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
/** By the name that is shown, then by path. Not by newest activity: a project must not move while the user reads or aims at it. Plain comparison gives the same order in every language. */
export const byName = (a: { name: string; path: string }, b: { name: string; path: string }): number => compare(a.name, b.name) || compare(a.path, b.path)

/** Oldest first, so that agents keep their place when a new one starts. */
export const byStart = (a: RunState, b: RunState): number => a.round.startedAt - b.round.startedAt || a.id.localeCompare(b.id)

/** Without this, an agent would vanish in the middle of its work. */
const justFinished = (card: Card): Card => ({ ...card, ...(card.stoppedAtLimit ? {} : { activity: '100% complete' }), action: null, facts: null })

/** Whether it shows its end in its place for a moment. A stop at the limit must be seen, and a notification needs it on the board. */
export const endsInView = ({ status, round }: RunState): boolean => status === 'finished' || (isOver(status) && round.stoppedAtLimit === true)

const isLive = (run: RunState, { finishing }: Extras): boolean => !isOver(run.status) || (endsInView(run) && finishing?.has(run.id) === true)
const endOf = ({ round }: RunState): number => round.closedAt ?? round.lastActivityAt

/** The ids of the sessions whose finished agents are shown. One session can have agents in several projects. They are those with an agent at work, or else the one in which an agent ended last. All others are in the history. Hidden agents don't count, because the user can't see why they would matter. */
function currentOf({ projects }: EngineState, now: number, extras: Extras): Set<string> {
  const seen = (s: SessionState) => s.runs.filter((run) => !isHidden(extras.settings ?? DEFAULT_SETTINGS, run.meta))
  const sessions = projects.flatMap((p) => p.sessions), atWork = sessions.filter((s) => seen(s).some((run) => isLive(run, extras)))
  if (atWork.length) return new Set(atWork.map((s) => s.id))
  let last: SessionState | undefined, end = -Infinity
  for (const s of sessions) if (now - s.lastActivityAt < FINISHED_FOR) for (const run of seen(s)) if (endOf(run) > end) { last = s; end = endOf(run) }
  return new Set(last && [last.id])
}

/** The live state as screens show it: grouped by project, without results or tool calls. */
export function toBoard(state: EngineState, now: number, extras: Extras = {}): Board {
  const current = currentOf(state, now, extras)
  const projects = state.projects.flatMap(({ path, name, sessions }): BoardProject[] => {
    const live: RunState[] = []
    const finished: Card[] = []
    for (const s of sessions) {
      for (const run of s.runs) {
        if (isLive(run, extras)) live.push(run)
        else if (current.has(s.id)) finished.push(toCard(run, extras))
      }
    }
    if (!live.length && !finished.length) return []
    const running = live.sort(byStart).map((run) => toCard(run, extras)).map((c) => (c.over ? justFinished(c) : c))
    finished.sort((a, b) => b.endedAt! - a.endedAt!)
    const { settings = DEFAULT_SETTINGS } = extras
    const hidden = finished.filter((c) => isHidden(settings, c)).slice(0, FINISHED_SHOWN), others = finished.filter((c) => !isHidden(settings, c))
    const sent = new Set([...hidden, ...others.slice(0, FINISHED_SHOWN)])
    return [{ path, name: shorten(name), running, finished: finished.filter((c) => sent.has(c)), finishedCount: hidden.length + others.length }]
  }).sort(byName)
  return { projects, runningCount: projects.reduce((n, p) => n + p.running.filter((c) => !c.over).length, 0), today: state.today, problems: state.problems, offersAddon: !state.checklistSeen && !extras.hasAddon, feedback: extras.feedback ?? [], detailsAt: extras.detailsAt ?? 0 }
}
