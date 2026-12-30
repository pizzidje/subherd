import { createHash } from 'node:crypto'
import { byName, byStart } from './board.js'
import type { EngineState, RunState } from './engine.js'
import { formatCount } from './format.js'
import { isHidden, limitOf, type Settings } from './settings-shape.js'
import { isOver, openCall, type Status } from './status.js'
import type { RunSummary } from './summaries.js'
import {
  FAILED_TIMES, FOLLOW_UP_RUNS, FOLLOW_UP_SHARE, LOW_SCORE, MIN_SCORES, PERIOD, RARE_RUNS, REPEATED_TIMES, REREAD_TIMES, SAME_PROBLEM_RUNS, STUCK_AFTER, TIMES_USUAL_USE,
} from './thresholds.js'
import { totalOf } from './tokens.js'
import { sumTokens } from './tracker.js'
import type { Round, ToolCall } from './types.js'
import { usualUse, type Usual } from './usual.js'
import { callText, shorten } from './words.js'

export const SIGNALS = ['command-failing', 'repeating', 'rereading', 'stuck', 'heavy-use'] as const
export type Signal = (typeof SIGNALS)[number]
export interface Found {
  signal: Signal; callIds: string[]
  /** What tells this finding from others like it in the same round. */
  key: string
  /** How many times over the threshold was reached. */
  level: number
}

/** Puts these into their groups, next to what is already there. Groups and what is in them stay in the order they came. */
function group<T>(all: T[], keyOf: (c: T) => string | undefined, groups = new Map<string, T[]>()): Map<string, T[]> {
  for (const c of all) {
    const key = keyOf(c)
    if (key === undefined) continue
    const others = groups.get(key)
    if (others) others.push(c)
    else groups.set(key, [c])
  }
  return groups
}

/**
 * What the calls of a round have shown so far. Boards are made several times a second, and a round can have hundreds of calls, so
 * each is put into its groups once: calls are only ever added, and what they did stays the same. Whether they failed comes later.
 */
interface Known { calls: number; failed: number; found: Found[]; reads: Map<string, ToolCall[]>; same: Map<string, ToolCall[]> }
const remembered = new WeakMap<Round, Known>()

/** What can be seen in the calls alone, so it stays true after the run. */
export function callSignals(round: Round): Found[] {
  const calls = round.toolCalls.length
  const failed = round.toolCalls.reduce((n, c) => n + (c.isError ? 1 : 0), 0)
  const old = remembered.get(round)
  if (old?.calls === calls && old.failed === failed) return old.found
  const added = round.toolCalls.slice(old?.calls ?? 0)
  const reads = group(added, (c) => (c.name === 'Read' ? c.target : undefined), old?.reads)
  const same = group(added, (c) => `${c.name} ${c.inputHash}`, old?.same)
  const found = lookThrough(reads, same)
  remembered.set(round, { calls, failed, found, reads, same })
  return found
}

function lookThrough(reads: Known['reads'], same: Known['same']): Found[] {
  const found = (signal: Signal, calls: ToolCall[], threshold: number): Found => ({ signal, callIds: calls.map((c) => c.id), key: calls[0]!.id, level: Math.floor(calls.length / threshold) })
  const rereading = [...reads.values()].filter((g) => g.length >= REREAD_TIMES)
  const reread = new Set(rereading.flat())
  const repeated = [...same.values()].flatMap((g): Found[] => {
    const failed = g.filter((c) => c.isError)
    if (failed.length >= FAILED_TIMES) return [found('command-failing', failed, FAILED_TIMES)]
    return g.length >= REPEATED_TIMES && !reread.has(g[0]!) ? [found('repeating', g, REPEATED_TIMES)] : []
  })
  return [...repeated, ...rereading.map((g) => found('rereading', g, REREAD_TIMES))]
}

export interface Around { status: Status; now: number; usual: Usual | null; limit: number | null; /** Of the whole run, which is what a limit is for. */ runTokens: number }

/** Everything worth mentioning about a round. */
export function signalsOf(round: Round, { status, now, usual, limit, runTokens }: Around): Found[] {
  const found = [...callSignals(round)]
  if (!isOver(status)) {
    const call = status === 'long-step' ? openCall(round) : undefined
    const since = call?.startedAt ?? round.lastActivityAt
    if ((call || status === 'quiet') && now - since >= STUCK_AFTER) found.push({ signal: 'stuck', callIds: call ? [call.id] : [], key: String(since), level: Math.floor((now - since) / STUCK_AFTER) })
  }
  const much = (usual?.tokens.median ?? 0) * TIMES_USUAL_USE
  const tokens = much ? totalOf(sumTokens([round])) : 0
  if (limit !== null && runTokens > limit) found.push({ signal: 'heavy-use', callIds: [], key: 'limit', level: Math.floor(runTokens / limit) })
  else if (much && tokens >= much) found.push({ signal: 'heavy-use', callIds: [], key: 'usual', level: Math.floor(tokens / much) })
  return found
}

export type FeedbackLabel = 'This run' | 'Instructions' | 'Keep or discard'
export interface FeedbackItem {
  /** The same between updates. Changes when the count grows by another full threshold, so a dismissed item can come back. */
  id: string
  label: FeedbackLabel; agentType: string
  what: string; todo: string; evidence: { runId: string; callIds: string[] }[]
  /** The agent's own words after a run with trouble, so it deserves more doubt than what the app counted. */
  fromAgent?: true
}
/** From 1 to 5. */
export interface Score { agentType: string; value: number; from: 'rating' | 'lesson' }
/** An agent with a file of its own, which the user can change or remove. */
export interface CustomAgent { name: string; addedAt: number }

const LABELS: FeedbackLabel[] = ['This run', 'Instructions', 'Keep or discard']
const MOST_EVIDENCE = 5
const MOST_LESSONS = 20
export const MOST_CALLS = 20
const MOST_ITEMS = 50
const idOf = (...parts: (string | number)[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24)
const minutes = (ms: number) => { const m = Math.floor(ms / 60_000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min` }

function whatHappened(worst: Found, run: RunState, limit: number | null, now: number): [what: string, todo: string] {
  const { round, tokens, roundTokens, usual } = run
  const call = round.toolCalls.find((c) => c.id === worst.callIds[0])
  const name = call ? shorten(callText(call)) : ''
  const times = worst.callIds.length
  switch (worst.signal) {
    case 'command-failing': return [`"${name}" failed ${times} times.`, 'Open the evidence to see why. Stop the agent if it keeps trying the same thing.']
    case 'repeating': return [`Did the same thing ${times} times: ${name}.`, 'Check that it is not going in circles.']
    case 'rereading': return [`Read the same file ${times} times: ${name.replace(/^Reading /, '')}.`, 'Check that it is still making progress.']
    case 'stuck': return [call ? `"${name}" has been running for ${minutes(now - call.startedAt)}.` : `Nothing has happened for ${minutes(now - round.lastActivityAt)}.`, 'Look at its Claude Code window. It may be waiting for your permission.']
    case 'heavy-use': return worst.key === 'limit'
      ? [`Used ${formatCount(totalOf(tokens))} tokens, over your ${formatCount(limit!)} limit.`, 'Check that it is still working on what you asked.']
      : [`Used ${formatCount(totalOf(roundTokens))} tokens. It normally uses about ${formatCount(usual!.tokens.median)}.`, 'Check that it is still working on what you asked.']
  }
}

/** One item per run and kind of problem, or an agent in a loop would fill the screen. */
function runItems(run: RunState, settings: Settings, now: number): FeedbackItem[] {
  const { status, usual, round, meta } = run
  const limit = limitOf(settings, meta.agentType)
  const all = signalsOf(round, { status, now, usual, limit, runTokens: totalOf(run.tokens) })
  return [...new Set(all.map((f) => f.signal))].map((signal) => {
    const found = all.filter((f) => f.signal === signal)
    const worst = found.reduce((a, b) => (b.callIds.length > a.callIds.length ? b : a))
    const [what, todo] = whatHappened(worst, run, limit, now)
    const episode = signal === 'stuck' || signal === 'heavy-use' ? worst.key : ''
    return {
      id: idOf(run.id, round.index, signal, episode, found.reduce((n, f) => n + f.level, 0)), label: 'This run', agentType: shorten(meta.agentType), what, todo,
      evidence: [{ runId: run.id, callIds: found.flatMap((f) => f.callIds).slice(-MOST_CALLS) }],
    }
  })
}

const ADVICE: Record<Signal, [what: (runs: number) => string, todo: string]> = {
  'command-failing': [(n) => `The same command kept failing in ${n} runs.`, 'Put the right command, or how to check it, in its instructions or in the task you give it.'],
  repeating: [(n) => `It repeated the same step in ${n} runs.`, 'Tell it when to stop and try something else.'],
  rereading: [(n) => `It kept reading the same file again in ${n} runs.`, 'Tell it to write down what it needs the first time.'],
  stuck: [(n) => `It got stuck in ${n} runs.`, 'Tell it what to do when a step takes too long.'],
  'heavy-use': [(n) => `It used far more tokens than usual, or passed your limit, in ${n} runs.`, 'Give it smaller tasks, or say in its instructions where to stop.'],
}

/** What agents wrote themselves. The same words from the same agent are one item, newest first. */
function lessonItems(recent: Map<string, RunSummary[]>, settings: Settings): FeedbackItem[] {
  const dismissed = new Set(settings.dismissed)
  return [...recent].flatMap(([agentType, all]) => {
    const runs = all.filter((r) => r.lesson && !isHidden(settings, r)).sort((a, b) => b.endedAt - a.endedAt)
    return [...group(runs, (r) => r.lesson!.text)].map(([text, same]) => ({
      at: same[0]!.endedAt,
      item: {
        // Not from a run: those age out and get follow-ups, and a dismissed one would come back.
        id: idOf('lesson', agentType, text), label: 'Instructions', agentType: shorten(agentType), what: text,
        todo: "If it is right, write it in your own words into the agent's instructions or the task you give it.",
        evidence: same.slice(0, MOST_EVIDENCE).map((r) => ({ runId: r.id, callIds: r.lesson!.callIds })), fromAgent: true,
      } satisfies FeedbackItem,
    }))
  // Dismissed ones go before the cut, or they would take the places of others.
  }).filter(({ item }) => !dismissed.has(item.id)).sort((a, b) => b.at - a.at).slice(0, MOST_LESSONS).map(({ item }) => item)
}

interface Past { history: RunSummary[]; scores: Score[]; customAgents: CustomAgent[]; settings: Settings }

function agentItems({ history, scores, customAgents, settings }: Past, running: { id: string; agentType: string }[], now: number): FeedbackItem[] {
  const recent = group(history.filter((r) => r.endedAt > now - PERIOD), (r) => r.agentType)
  const instructions: FeedbackItem[] = []
  const keep: FeedbackItem[] = []
  const add = (to: FeedbackItem[], agentType: string, kind: string, level: number, what: string, todo: string, runs: { runId: string; callIds: string[] }[] = []) =>
    to.push({ id: idOf('agent', agentType, kind, level), label: to === keep ? 'Keep or discard' : 'Instructions', agentType: shorten(agentType), what, todo, evidence: runs.slice(0, MOST_EVIDENCE) })

  for (const [agentType, all] of recent) {
    const runs = all.filter((r) => !isHidden(settings, r))
    const limit = limitOf(settings, agentType)
    const much = (usualUse(history.flatMap((r) => r.rounds), agentType)?.tokens.median ?? 0) * TIMES_USUAL_USE
    const isHeavy = (r: RunSummary) => (limit !== null && totalOf(r.tokens) > limit) || (much > 0 && r.rounds.some((x) => x.tokens >= much))
    for (const signal of Object.keys(ADVICE) as Signal[]) {
      const hit = runs.flatMap((r) => {
        const calls = (r.signals ?? []).filter((s) => s.signal === signal)
        return calls.length || (signal === 'heavy-use' && isHeavy(r)) ? [{ runId: r.id, callIds: calls.flatMap((s) => s.callIds).slice(-MOST_CALLS) }] : []
      })
      const [what, todo] = ADVICE[signal]
      if (hit.length >= SAME_PROBLEM_RUNS) add(instructions, agentType, signal, Math.floor(hit.length / SAME_PROBLEM_RUNS), what(hit.length), todo, hit)
    }
    const followed = runs.filter((r) => r.rounds.length > 1)
    if (runs.length >= FOLLOW_UP_RUNS && followed.length / runs.length > FOLLOW_UP_SHARE) {
      add(instructions, agentType, 'follow-ups', Math.floor(followed.length / FOLLOW_UP_RUNS), `It needed follow-up messages in ${followed.length} of its ${runs.length} runs.`, 'Say in its instructions what a finished result must contain.', followed.map((r) => ({ runId: r.id, callIds: [] })))
    }
  }

  const reachesBack = history.some((r) => r.endedAt <= now - PERIOD)
  for (const { name, addedAt } of customAgents) {
    const own = scores.filter((s) => s.agentType === name)
    const average = own.reduce((n, s) => n + s.value, 0) / own.length
    if (own.length >= MIN_SCORES && average < LOW_SCORE) add(keep, name, 'scores', Math.floor(own.length / MIN_SCORES), `It scores ${average.toFixed(1)} of 5 on average, from ${own.length} scores.`, 'Improve its instructions, or consider removing it.')
    const runs = new Set([...(recent.get(name) ?? []).map((r) => r.id), ...running.filter((r) => r.agentType === name).map((r) => r.id)]).size
    if (reachesBack && addedAt <= now - PERIOD && runs <= RARE_RUNS) add(keep, name, 'rare', 0, `It ${runs ? 'ran only once' : 'did not run'} in the last 30 days.`, 'Keep it if you still need it. If not, consider removing its file.')
  }
  return [...instructions, ...keep, ...lessonItems(recent, settings)]
}

/** The part about past runs changes rarely, while the board is made several times a second. */
let last: { past: Past; key: string; items: FeedbackItem[] } | undefined
function rememberedAgentItems(past: Past, state: EngineState, now: number): FeedbackItem[] {
  const running = state.projects.flatMap((p) => p.sessions.flatMap((s) => s.runs.map((r) => ({ id: r.id, agentType: r.meta.agentType }))))
  const key = JSON.stringify([Math.floor(now / 3_600_000), running])
  if (last?.key !== key || (Object.keys(past) as (keyof Past)[]).some((k) => last!.past[k] !== past[k])) last = { past, key, items: agentItems(past, running, now) }
  return last.items
}

/** The first of each list, then the second of each, and so on. */
const inRounds = <T>(lists: T[][]): T[] => Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat()

/** What to improve or reconsider, most urgent first. Only ever a suggestion. */
export function feedbackFor({ state, now, history, scores, customAgents, settings }: Past & { state: EngineState; now: number }): FeedbackItem[] {
  const dismissed = new Set(settings.dismissed), wanted = (i: FeedbackItem) => !dismissed.has(i.id)
  // In the order of the cards, so that an item doesn't move while the user aims at it.
  const projects = state.projects.map((p) => ({ ...p, name: shorten(p.name) })).sort(byName).map((p) => p.sessions.flatMap((s) => s.runs.filter((r) => !isOver(r.status) && !isHidden(settings, r.meta))).sort(byStart).map((r) => runItems(r, settings, now).filter(wanted)))
  // When not all fit, every project gets its turn, with its newest run first.
  const chosen = new Set(inRounds(projects.map((runs) => inRounds(runs.toReversed()))).slice(0, MOST_ITEMS))
  const others = rememberedAgentItems({ history, scores, customAgents, settings }, state, now).filter(wanted).sort((a, b) => LABELS.indexOf(a.label) - LABELS.indexOf(b.label))
  return [...projects.flat(2).filter((i) => chosen.has(i)), ...others].slice(0, MOST_ITEMS)
}
