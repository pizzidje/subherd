import { createHash } from 'node:crypto'
import { lessonIn, updateChecklist, withoutLessons } from './checklist.js'
import { addTokens, NO_TOKENS } from './tokens.js'
import type { Lines, LogRow, ResponseUse, Round, TokenCounts, ToolCall, ToolUse } from './types.js'
import { firstOf } from './words.js'

const HANDBACK = 'SubagentHandback'
const LONGEST_ABOUT = 200
const LONGEST_MESSAGE = 2_000
const LONGEST_REQUEST = 5_000
const MOST_MESSAGES = 200
/** The lines that carry the checklist, which is shown on its own. */
const MARKS = /^\[\[(?:plan|step \d+\/\d+)\]\].*$/gm

type Response = Extract<LogRow, { kind: 'response' }>

/** Builds an agent's rounds from its log rows, in order. */
export class RunTracker {
  readonly rounds: Round[] = []
  /** Every counted response in the order it was read, so totals can be kept up to date without starting over. */
  readonly uses: ResponseUse[] = []
  cwd?: string
  /** Kept for the whole log, because one message is written as several rows. */
  private readonly seenMessages = new Set<string>()
  private readonly calls = new Map<string, ToolCall>()
  private openCalls: ToolCall[] = []
  private lastText = ''
  /**
   * When the agent last ended its turn without handing back. That alone doesn't mean it finished: after a cut-off response
   * or while a background task runs, Claude Code continues the same work minutes later. A new request does end the round.
   */
  private turnEndedAt?: number

  push(row: LogRow): void {
    this.cwd ??= row.cwd
    let round = this.rounds.at(-1)
    // A note is about the work that is going on: it opens no round and changes nothing else.
    if (row.kind === 'note') {
      if (round) round.note ??= { at: row.at, ...(row.callId === undefined ? {} : { callId: row.callId }), ...stepOf(round) }
      return
    }
    if (row.kind === 'interrupted') {
      if (round && round.closedAt === undefined) { round.interruptedAt = row.at; if (row.atLimit) round.stoppedAtLimit = true; round.lastActivityAt = Math.max(round.lastActivityAt, row.at) }
      return
    }
    if (row.kind === 'prompt' && !row.automatic && round) round.closedAt ??= this.turnEndedAt ?? round.interruptedAt
    if (!round || (row.kind === 'prompt' && round.closedAt !== undefined)) round = this.open(row.at)
    if (row.kind === 'prompt' && !row.automatic) round.request ??= cut(row.text.trim(), LONGEST_REQUEST)
    round.lastActivityAt = Math.max(round.lastActivityAt, row.at)
    // A result can still come late, but only an agent that goes on is asked or answers.
    if (row.kind !== 'tool-results') round.interruptedAt = undefined
    // One message is written as several rows, and the rest of it can come after the stop.
    if (row.kind === 'prompt' || (row.kind === 'response' && !(row.messageId && this.seenMessages.has(row.messageId)))) round.stoppedAtLimit = undefined

    if (row.kind === 'tool-results') {
      for (const { id, isError } of row.results) {
        const call = this.calls.get(id)
        if (call && call.isError === undefined) { call.endedAt = row.at; call.isError = isError }
      }
    } else if (row.kind === 'response') {
      this.addResponse(round, row)
    }
  }

  /** Adds usage recorded outside the log to the round it happened in. False if it was already counted. */
  addUse(use: ResponseUse): boolean {
    const round = this.rounds.findLast((r) => r.startedAt <= use.at) ?? this.rounds[0]
    if (!round || this.seenMessages.has(use.messageId)) return false
    this.count(round, use)
    return true
  }

  private count(round: Round, use: ResponseUse): void {
    this.seenMessages.add(use.messageId)
    round.responses.push(use)
    this.uses.push(use)
  }

  private open(at: number): Round {
    const round: Round = { index: this.rounds.length, startedAt: at, lastActivityAt: at, toolCalls: [], responses: [], said: [], endedOnApiError: false }
    this.rounds.push(round)
    this.lastText = ''
    this.turnEndedAt = undefined
    return round
  }

  private addResponse(round: Round, row: Response): void {
    if (!row.messageId || !this.seenMessages.has(row.messageId)) {
      // A new response can only come after every earlier call was settled, even if its result was never logged.
      for (const call of this.openCalls) call.endedAt ??= row.at
      this.openCalls = []
      this.count(round, { messageId: row.messageId, at: row.at, model: row.model, speed: row.speed, usage: row.usage, ...(row.usageKnown || row.apiError ? {} : { unknownUsage: true as const }) })
    }
    round.endedOnApiError = row.apiError
    for (const text of row.texts) {
      follow(round, text)
      readLesson(round, text)
      // The lessons go first, as they do from the report, so that the report is still recognised in what was said.
      const rest = withoutLessons(text)
      // A message with only the lesson must not take the place of a report written before it.
      if (rest.trim()) this.lastText = rest
      const message = rest.replace(MARKS, '').trim()
      if (message) round.said.push({ at: row.at, text: cut(message, LONGEST_MESSAGE), ...stepOf(round) })
      if (round.said.length > MOST_MESSAGES) { round.said.shift(); round.saidBefore = (round.saidBefore ?? 0) + 1 }
    }
    for (const use of row.toolUses) this.addToolUse(round, use, row.at)

    const handback = row.toolUses.find((u) => u.name === HANDBACK)
    const endedTurn = !handback && row.stopReason === 'end_turn' && !row.apiError
    const report = handback?.input.message
    if (typeof report === 'string') readLesson(round, report)
    if (handback) round.closedAt = row.at
    this.turnEndedAt = endedTurn ? row.at : undefined
    if (handback || endedTurn) {
      const handed = typeof report === 'string' ? withoutLessons(report) : ''
      round.result = (handed.trim() ? handed : this.lastText) || undefined
    } else if (round.closedAt === undefined) {
      round.result = undefined
    }
  }

  private addToolUse(round: Round, use: ToolUse, at: number): void {
    if (use.name === HANDBACK || this.calls.has(use.id)) return
    const call: ToolCall = {
      id: use.id, name: use.name, startedAt: at,
      inputHash: fingerprintOf(use),
      ...targetOf(use), ...aboutOf(use), ...linesOf(use), ...stepOf(round),
    }
    this.calls.set(use.id, call)
    this.openCalls.push(call)
    round.toolCalls.push(call)
  }
}

function follow(round: Round, text: string): void {
  const before = round.checklist, list = round.checklist = updateChecklist(before, text)
  if (list && list !== before) round.step = list.current ? { number: list.current, name: list.steps[list.current - 1]! } : undefined
}

function readLesson(round: Round, text: string): void {
  const lesson = lessonIn(text)
  if (lesson) round.lesson = copyOf(lesson)
}

/** Two calls of a tool with the same one do the same. Claude writes another description to a command each time, so that is left out. */
export const fingerprintOf = ({ name, input }: Pick<ToolUse, 'name' | 'input'>): string => {
  const { description, ...rest } = input
  return createHash('sha256').update(JSON.stringify(name === 'Bash' || name === 'PowerShell' ? rest : input)).digest('hex')
}

const stepOf = ({ step }: Round) => (step ? { step } : {})

/** Only Claude Code's own: what another tool calls a file can be an address with a key in it. */
const FILE_TOOLS = new Set(['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'NotebookRead'])

function targetOf({ name, input }: ToolUse): { target?: string } {
  const file = input.file_path ?? input.notebook_path
  if (FILE_TOOLS.has(name)) return typeof file === 'string' && !file.includes('://') ? { target: file } : {}
  if (name === 'Bash' && typeof input.command === 'string') {
    // Skip leading NAME=value settings, since their values can be secrets. Anything less plain gives no target at all.
    const program = /^\s*(?:\w+=(?:"[^"\\$`]*"|'[^']*'|[\w./:@%+,-]*)\s+)*([\w./~+-]+)(?=\s|;|$)/.exec(input.command)?.[1]
    if (program) return { target: copyOf(program) }
  }
  return {}
}

const linesIn = (text: unknown): string[] => (typeof text === 'string' && text ? text.replace(/\r?\n$/, '').split('\n') : [])

/** What an edit takes along unchanged at its start and end doesn't count. */
function changeOf(before: string[], after: string[]): Lines {
  const most = Math.min(before.length, after.length)
  let start = 0, end = 0
  while (start < most && before[start] === after[start]) start++
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end++
  return { added: after.length - start - end, removed: before.length - start - end }
}

/** Only numbers: the text itself stays in the log. A file that is written whole has no lines before, because the log doesn't say. None for an edit of every such place, because it doesn't say how many there are. */
function linesOf({ name, input }: ToolUse): { lines?: Lines } {
  const lines = name === 'Write' ? changeOf([], linesIn(input.content)) : name === 'Edit' && !input.replace_all ? changeOf(linesIn(input.old_string), linesIn(input.new_string)) : undefined
  return lines && lines.added + lines.removed ? { lines } : {}
}

/** Which part of each tool's input says, in words, what the call is for. */
const ABOUT: Record<string, string> = { Bash: 'description', Grep: 'pattern', Glob: 'pattern', WebSearch: 'query', Agent: 'description', Task: 'description', Skill: 'skill' }

/** Only the site: the rest of an address can hold secrets. */
const siteOf = (url: unknown) => (typeof url === 'string' && URL.canParse(url) ? new URL(url).hostname : undefined)

/** Connected tools have no fixed shape, so this uses common names. Typed text, paths and bodies are left out: they can hold secrets. */
function aboutConnected({ action_summary, description, query, action, element, url }: Record<string, unknown>): unknown {
  const steps = [action, element].filter((s) => typeof s === 'string').join(' ').replaceAll('_', ' ')
  return [action_summary, description, query, steps].find((s) => typeof s === 'string' && s) ?? siteOf(url)
}

function aboutOf({ name, input }: ToolUse): { about?: string } {
  const about = name.startsWith('mcp__') ? aboutConnected(input) : name === 'WebFetch' ? siteOf(input.url) : Object.hasOwn(ABOUT, name) ? input[ABOUT[name]!] : undefined
  const text = typeof about === 'string' ? about.replace(/\s+/g, ' ').trim() : ''
  return text ? { about: cut(text, LONGEST_ABOUT) } : {}
}

/** A part cut out of a long string keeps the whole string in memory; a copy doesn't. */
export const copyOf = (part: string): string => Buffer.from(part).toString()

const cut = (text: string, most: number): string => (text.length > most ? `${copyOf(firstOf(text, most))}…` : text)

export const sumTokens = (rounds: Round[]): TokenCounts =>
  rounds.flatMap((r) => r.responses).reduce((sum, r) => addTokens(sum, r.usage), NO_TOKENS)
