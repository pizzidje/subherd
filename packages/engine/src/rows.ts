import { NOTE_START, STOP_START } from './note-text.js'
import type { LogRow, TokenCounts, ToolUse } from './types.js'
import { shorten } from './words.js'

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
/** No answer has a billion tokens. One such number in a log would make every total it is part of meaningless, or endless. */
const count = (v: unknown) => (typeof v === 'number' && v > 0 && v < 1e9 ? v : 0)
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)

export function readUsage(usage: Obj): TokenCounts {
  const split = isObj(usage.cache_creation) ? usage.cache_creation : null
  return {
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    cacheRead: count(usage.cache_read_input_tokens),
    cacheWrite5m: split ? count(split.ephemeral_5m_input_tokens) : count(usage.cache_creation_input_tokens),
    cacheWrite1h: split ? count(split.ephemeral_1h_input_tokens) : 0,
  }
}

const INTERRUPTED = /^\[Request interrupted by user( for tool use)?\]$/

/** Follow-ups from the parent ("coordinator") or another agent ("peer") are marked like Claude Code's own messages, but have an origin. */
function isAutomatic({ isMeta, origin }: Obj): boolean {
  const from = isObj(origin) ? origin.kind : undefined
  return isMeta === true && from !== 'coordinator' && from !== 'peer'
}

/** Only a hook's note counts: a message that merely starts like one stays a message. */
function readNote({ type, hookEvent, toolUseID, content }: Obj, base: { at: number; cwd?: string }): LogRow | null {
  if (type !== 'hook_additional_context' || hookEvent !== 'PostToolUseFailure') return null
  if (!Array.isArray(content) || !content.every((c) => typeof c === 'string') || !content[0]?.startsWith(NOTE_START)) return null
  return { ...base, kind: 'note', ...(typeof toolUseID === 'string' ? { callId: toolUseID } : {}) }
}

/** The plugin's hook ended the agent's work. Another hook's stop is none of ours. */
const readStop = ({ type, message }: Obj, base: { at: number; cwd?: string }): LogRow | null =>
  (type === 'hook_stopped_continuation' && typeof message === 'string' && message.includes(STOP_START) ? { ...base, kind: 'interrupted', atLimit: true } : null)

/** Reads one log line. Anything unknown, damaged or irrelevant gives null, never an error. */
export function parseRow(line: string): LogRow | null {
  let row: unknown
  try { row = JSON.parse(line) } catch { return null }
  if (!isObj(row)) return null
  const at = typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : NaN
  if (Number.isNaN(at)) return null
  const base = { at, ...(typeof row.cwd === 'string' ? { cwd: row.cwd } : {}) }

  if (row.type === 'attachment') return isObj(row.attachment) ? readStop(row.attachment, base) ?? readNote(row.attachment, base) : null
  const { message } = row
  if (!isObj(message) || (row.type !== 'user' && row.type !== 'assistant')) return null
  const blocks = Array.isArray(message.content) ? message.content.filter(isObj) : []
  const texts = typeof message.content === 'string'
    ? [message.content]
    : blocks.filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text as string)

  if (row.type === 'user') {
    const results = blocks.filter((b) => b.type === 'tool_result' && typeof b.tool_use_id === 'string')
    if (!results.length && INTERRUPTED.test(texts.join('\n'))) return { ...base, kind: 'interrupted' }
    return results.length
      ? { ...base, kind: 'tool-results', results: results.map((b) => ({ id: b.tool_use_id as string, isError: b.is_error === true })) }
      : { ...base, kind: 'prompt', text: texts.join('\n'), automatic: isAutomatic(row) }
  }

  const usage = isObj(message.usage) ? message.usage : {}
  const toolUses: ToolUse[] = blocks
    .filter((b) => b.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string')
    .map((b) => ({ id: b.id as string, name: shorten(b.name as string), input: isObj(b.input) ? b.input : {} }))
  return {
    ...base, kind: 'response', messageId: str(message.id, ''), model: str(message.model, 'unknown'), speed: str(usage.speed, 'standard'),
    usage: readUsage(usage), usageKnown: typeof usage.output_tokens === 'number', texts, toolUses,
    stopReason: typeof message.stop_reason === 'string' ? message.stop_reason : null, apiError: row.isApiErrorMessage === true,
  }
}
