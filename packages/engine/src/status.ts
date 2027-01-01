import { percent } from './checklist.js'
import type { Round, ToolCall } from './types.js'

const MINUTE = 60_000
const QUIET_AFTER = 2 * MINUTE
const LONG_STEP_AFTER = 5 * MINUTE
const ENDED_AFTER = 60 * MINUTE
const ENDED_AFTER_IN_CALL = 180 * MINUTE
/** Claude Code writes its finished or stopped mark just after the last activity. The allowance covers imprecise file times. */
const MARK_ALLOWANCE = 1_000

export interface RunMeta {
  agentType: string; isBuiltIn: boolean; description: string; model?: string; parentAgentId?: string
  finished: boolean; stoppedByUser: boolean
  /** When the meta file last changed, so marks from before an agent continued are ignored. */
  updatedAt: number
}

export const STATUSES = ['stopped', 'failed', 'finished', 'ended', 'long-step', 'quiet', 'working'] as const
export type Status = (typeof STATUSES)[number]
/** What every version of the app calls them, the plain list included. */
export const STATUS_WORD: Record<Status, string> = {
  working: 'Working', 'long-step': 'Long step', quiet: 'Quiet', ended: 'Ended', failed: 'Failed', stopped: 'Stopped', finished: 'Finished',
}

export const isOver = (s: Status | null): boolean => s === 'finished' || s === 'stopped' || s === 'failed' || s === 'ended'

/** The one that started first. */
export function openCall(round: Round): ToolCall | undefined {
  let first: ToolCall | undefined
  for (const c of round.toolCalls) if (c.endedAt === undefined && (!first || c.startedAt < first.startedAt)) first = c
  return first
}

export function getStatus(round: Round, meta: RunMeta, now: number): Status {
  const flagsApply = meta.updatedAt >= Math.max(round.startedAt, round.lastActivityAt - MARK_ALLOWANCE)
  if (flagsApply && meta.stoppedByUser) return 'stopped'
  // For Claude Code such an agent has finished, but its work was cut off.
  if (round.stoppedAtLimit) return 'stopped'
  const finished = flagsApply && meta.finished
  if (finished && round.endedOnApiError) return 'failed'
  if (finished) return 'finished'
  // Stopping a whole chat stops its agents too, but Claude Code writes that only in their logs, not in the meta files.
  if (round.interruptedAt !== undefined) return 'stopped'
  if (round.closedAt !== undefined) return 'finished'

  const silence = now - round.lastActivityAt
  const call = openCall(round)
  if (call) {
    if (silence >= ENDED_AFTER_IN_CALL) return 'ended'
    return now - call.startedAt >= LONG_STEP_AFTER ? 'long-step' : 'working'
  }
  if (silence >= ENDED_AFTER) return 'ended'
  return silence >= QUIET_AFTER ? 'quiet' : 'working'
}

/** Null means there is no honest percentage to show. */
export function getProgress(round: Round, status: Status): number | null {
  if (status === 'finished') return 100
  return round.checklist ? percent(round.checklist) : null
}
