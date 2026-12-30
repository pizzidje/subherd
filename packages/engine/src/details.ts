import { APP_NAME } from './brand.js'
import { clean } from './list.js'
import type { LiveRun } from './live-run.js'
import { getProgress, type Status } from './status.js'
import type { RunSummary } from './summaries.js'
import { FAILED_TIMES } from './thresholds.js'
import { totalOf } from './tokens.js'
import { sumTokens } from './tracker.js'
import type { Rating } from './ratings.js'
import type { Checklist, Lines, Round, Step, TokenCounts, ToolCall } from './types.js'
import { callText, shorten } from './words.js'

export interface ToolUseCount { name: string; count: number; failed: number }
/** One thing an agent said or did. `step` is the step of its list that it was on, counted from 1. */
export type WorkItem = { step?: number } & (
  | { kind: 'said'; at: number; text: string }
  /** `target` is a file, or only the program of a command: the rest of it can hold secrets. */
  | { kind: 'did'; at: number; endedAt?: number; callId: string; tool: string; text: string; target?: string; lines?: Lines; failed: boolean }
  /** The agent got the note about a failing call. */
  | { kind: 'note'; at: number; text: string }
)
export interface RoundDetails {
  index: number; startedAt: number; endedAt: number; status: Status; progress: number | null; checklist?: Checklist
  tokens: number; toolCalls: number; tools: ToolUseCount[]; files: string[]
  errors: { callId: string; at: number; text: string }[]; tokensOverTime: { at: number; total: number }[]; result?: string
  request?: string
  /** The newest part of the work in order, and how much came before it. */
  work: WorkItem[]; earlier: number
}
export interface NestedRun { id: string; agentType: string; title: string; status: Status }
export interface RunDetails {
  /** The user's own thumb. */
  rating?: Rating
  id: string; agentType: string; title: string; model?: string; project: string; status: Status
  /** Written by the agent after a run with a note. */
  lesson?: string
  tokens: TokenCounts; startedAt: number; endedAt: number; rounds: RoundDetails[]; nested: NestedRun[]
  /** False when the log is gone and only the saved numbers remain. */
  fromLog: boolean
}

const MOST_POINTS = 120
const MOST_ERRORS = 200
const MOST_WORK = 200
const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

function tokensOverTime(round: Round): { at: number; total: number }[] {
  let total = 0
  // Compactions are recorded late, so put responses in order of time first.
  const all = [...round.responses].sort((a, b) => a.at - b.at).map((r) => ({ at: r.at, total: (total += totalOf(r.usage)) }))
  const every = Math.ceil(all.length / MOST_POINTS)
  return all.filter((_, i) => (all.length - 1 - i) % every === 0)
}

function toolsOf(round: Round): ToolUseCount[] {
  const tools = new Map<string, ToolUseCount>()
  for (const { name, isError } of round.toolCalls) {
    const t = tools.get(name) ?? { name, count: 0, failed: 0 }
    t.count++
    if (isError) t.failed++
    tools.set(name, t)
  }
  return [...tools.values()].sort((a, b) => b.count - a.count)
}

/** Names the call, because other calls can stand between it and the note. The name comes from the log, and may not change how the rest of the sentence reads. */
export function noteText(call?: Pick<ToolCall, 'name' | 'target' | 'about'>): string {
  const name = call && shorten(clean(callText(call)).trim())
  return `${APP_NAME} told it that ${name ? `"${name}"` : 'a call'} has failed ${FAILED_TIMES} times.`
}

/** Where the step is in the list as it is now. None when a new plan has left it out. */
function numberOf(step: Step | undefined, steps: string[] = []): { step?: number } {
  const number = !step ? 0 : steps[step.number - 1] === step.name ? step.number : steps.indexOf(step.name) + 1
  return number ? { step: number } : {}
}

const didOf = (c: ToolCall, steps?: string[]): WorkItem => ({
  kind: 'did', at: c.startedAt, callId: c.id, tool: c.name, text: callText(c), failed: c.isError === true,
  ...(c.endedAt === undefined ? {} : { endedAt: c.endedAt }), ...(c.target ? { target: c.target } : {}), ...(c.lines ? { lines: c.lines } : {}), ...numberOf(c.step, steps),
})

/** The newest work, and before it the calls someone asked to find. */
function workOf(r: Round, find: Set<string>): { work: WorkItem[]; earlier: number } {
  const steps = r.checklist?.steps
  // The report is shown on its own. Long messages end in "…" here, so compare what comes before it.
  const said = r.said.filter((s) => !r.result?.trim().startsWith(s.text.replace(/…$/, '')))
  const notes: WorkItem[] = r.note ? [{ kind: 'note', at: r.note.at, text: noteText(r.toolCalls.find((c) => c.id === r.note!.callId)), ...numberOf(r.note.step, steps) }] : []
  const all: WorkItem[] = [
    ...said.map(({ step, ...s }) => ({ kind: 'said' as const, ...s, ...numberOf(step, steps) })),
    ...notes,
    ...r.toolCalls.slice(-MOST_WORK).map((c) => didOf(c, steps)),
  ].sort((a, b) => a.at - b.at)
  const shown = new Set(all.slice(-MOST_WORK).map((w) => (w.kind === 'did' ? w.callId : '')))
  const found = r.toolCalls.filter((c) => find.has(c.id) && !shown.has(c.id)).map((c) => didOf(c, steps))
  const work = [...found, ...all.slice(-MOST_WORK)]
  return { work, earlier: Math.max(0, said.length + (r.saidBefore ?? 0) + notes.length + r.toolCalls.length - work.length) }
}

const roundDetails = (r: Round, status: Status, find: Set<string>): RoundDetails => ({
  index: r.index, startedAt: r.startedAt, endedAt: r.closedAt ?? r.lastActivityAt, status, progress: getProgress(r, status), checklist: r.checklist,
  tokens: totalOf(sumTokens([r])), toolCalls: r.toolCalls.length, tools: toolsOf(r),
  files: [...new Set(r.toolCalls.filter((c) => EDITS.has(c.name)).flatMap((c) => c.target ?? []))],
  errors: r.toolCalls.filter((c) => c.isError).slice(-MOST_ERRORS).map((c) => ({ callId: c.id, at: c.endedAt ?? c.startedAt, text: callText(c) })),
  tokensOverTime: tokensOverTime(r), result: r.result, request: r.request, ...workOf(r, find),
})

export function detailsOf(run: LiveRun, project: string, nested: NestedRun[], now: number, find: string[] = []): RunDetails | null {
  const summary = run.summary(project, now)
  if (!summary) return null
  const { rounds, signals: _, isBuiltIn: __, lesson, ...rest } = summary
  return { ...rest, ...(lesson ? { lesson: lesson.text } : {}), nested, fromLog: true, rounds: run.log.tracker.rounds.map((r, i) => roundDetails(r, rounds[i]!.status, new Set(find))) }
}

export function detailsFromSummary({ rounds, signals: _, isBuiltIn: __, lesson, ...rest }: RunSummary): RunDetails {
  return {
    ...rest, ...(lesson ? { lesson: lesson.text } : {}), nested: [], fromLog: false,
    rounds: rounds.map((r, index) => ({
      index, startedAt: r.endedAt - r.durationMs, endedAt: r.endedAt, status: r.status, progress: r.status === 'finished' ? 100 : null,
      tokens: r.tokens, toolCalls: r.toolCalls, tools: [], files: [], errors: [], tokensOverTime: [], work: [], earlier: 0,
    })),
  }
}
