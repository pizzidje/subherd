import { stripVTControlCharacters } from 'node:util'
import type { EngineState, RunState } from './engine.js'
import { formatDuration, formatTokens } from './format.js'
import { isOver, STATUS_WORD } from './status.js'
import { firstOf } from './words.js'

const MOST_PER_PROJECT = 15

/** Text without what a terminal takes for a command. Node's own function needs a minute for one that never ends, so a long beginning goes first. */
export const withoutCommands = (s: string) => stripVTControlCharacters(s.replace(/([\x1b\x9b])[[\]()#;?]{20,}/g, '$1'))

// Names come from log files, so remove anything a terminal would treat as a command, and signs that turn the reading direction. Joined emoji fall apart.
export const clean = (s: string) => withoutCommands(s).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\p{Cf}]/gu, '')

/** Calls, tokens and time are those of the current round, as on the cards. */
function line(r: RunState, now: number): string {
  const time = (r.round.closedAt ?? (isOver(r.status) ? r.round.lastActivityAt : now)) - r.round.startedAt
  return [
    `  ${firstOf(clean(r.meta.agentType), 26).padEnd(27)}`, STATUS_WORD[r.status].padEnd(10), (r.progress === null ? '--' : `${r.progress}%`).padStart(4),
    `${r.round.toolCalls.length} calls`.padStart(11), formatTokens(r.roundTokens).padStart(7), formatDuration(time).padStart(8),
  ].join(' ')
}

/** The agent list as text lines, running agents first. Names and numbers only, never prompts, titles, commands or results. `none` is what it says without any. */
export function renderList(state: EngineState, now: number, maxLines = Infinity, none = 'No subagents in the last 24 hours.'): string[] {
  const projects = state.projects.map((p) => ({
    name: clean(p.name),
    runs: p.sessions.flatMap((s) => s.runs).sort((a, b) => Number(isOver(a.status)) - Number(isOver(b.status)) || b.round.lastActivityAt - a.round.lastActivityAt),
  })).filter((p) => p.runs.length)
  if (!projects.length) return [none, ...state.problems.map((x) => `Problem: ${clean(x)}`)]

  const end = [...state.problems.map((x) => `Problem: ${clean(x)}`), 'Tokens are "at least": Claude Code does not log every request.']
  const build = (perProject: number) => projects.flatMap(({ name, runs }) => [
    name, ...runs.slice(0, perProject).map((r) => line(r, now)), ...(runs.length > perProject ? [`  and ${runs.length - perProject} more`] : []),
  ])
  let most = MOST_PER_PROJECT
  let body = build(most)
  while (body.length + end.length > maxLines && most > 1) body = build(--most)
  return [...body.slice(0, Math.max(1, maxLines - end.length)), ...end].slice(0, maxLines)
}
