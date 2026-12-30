import type { RunState } from './engine.js'
import { isOver } from './status.js'
import type { ToolCall } from './types.js'

const PLAIN: Record<string, string> = {
  Grep: 'Searching files', Glob: 'Searching files', WebFetch: 'Reading a page', WebSearch: 'Searching the web', Agent: 'Starting an agent', Task: 'Starting an agent',
}
/** Around what an agent wrote itself, on every screen: it may be what somebody else put where the agent read it. No quotes, because the text could end them. */
export const AGENT_WROTE = 'The agent wrote:', CHECK_IT = 'Written by the agent. It may repeat text that it read. Check it before you act on it.'
const LONGEST_TEXT = 200
/** The start or the end of a text, without half an emoji where it was cut. */
export const firstOf = (s: string, most: number): string => s.slice(0, most).replace(/[\ud800-\udbff]$/, '')
export const lastOf = (s: string, most: number): string => s.slice(-most).replace(/^[\udc00-\udfff]/, '')
export const shorten = (s: string): string => (s.length > LONGEST_TEXT ? `${firstOf(s, LONGEST_TEXT)}…` : s)
const fileName = (path: string) => path.split(/[\\/]/).at(-1) || path

/** How a tool's `about` text reads as a sentence. */
const EXPLAINED: Record<string, (about: string) => string> = {
  Bash: (a) => a, Grep: (a) => `Searching files for "${a}"`, Glob: (a) => `Looking for files like ${a}`, WebSearch: (a) => `Searching the web for "${a}"`, WebFetch: (a) => `Reading ${a}`,
  Agent: (a) => `Starting an agent: ${a}`, Task: (a) => `Starting an agent: ${a}`, Skill: (a) => `Using the ${a} skill`,
}

export function callText({ name, target, about }: Pick<ToolCall, 'name' | 'target' | 'about'>): string {
  if (about && Object.hasOwn(EXPLAINED, name)) return EXPLAINED[name]!(about)
  if (name === 'Bash') return target ? `Running ${fileName(target)}` : 'Running a command'
  if (name === 'Read') return target ? `Reading ${fileName(target)}` : 'Reading a file'
  if (name === 'Edit' || name === 'Write' || name === 'NotebookEdit') return target ? `Editing ${fileName(target)}` : 'Editing a file'
  const tool = /^mcp__.+?__(.+)$/s.exec(name)?.[1]?.replaceAll('_', ' ').trim()
  if (Object.hasOwn(PLAIN, name)) return PLAIN[name]!
  return `Using ${tool || name}${tool && about ? `: ${about}` : ''}`
}

/** What the agent does within its current step. Null without a step, because then `activityOf` already says it. */
export function actionOf({ round, status }: RunState): string | null {
  const call = round.toolCalls.at(-1)
  return !isOver(status) && round.checklist?.current && call ? callText(call) : null
}

/** What the agent is doing, in a few words: its own step if it reports steps, otherwise its latest tool call. */
export function activityOf({ round, status, meta }: RunState): string {
  if (!isOver(status)) {
    const step = round.checklist?.steps[round.checklist.current - 1]
    if (step) return step
    const call = round.toolCalls.at(-1)
    if (call) return callText(call)
  }
  return meta.description || 'Starting'
}

/** Shown where a percentage would be, when there is no honest one. */
export function factsOf({ progress, round, usual }: RunState): string | null {
  if (progress !== null) return null
  const n = round.toolCalls.length
  if (!n) return 'No tool calls yet'
  const text = `${n} tool call${n === 1 ? '' : 's'}`
  if (!usual) return text
  return n > usual.toolCalls.p90 ? `${text}, longer than usual` : `${text}, usually about ${usual.toolCalls.median}`
}
