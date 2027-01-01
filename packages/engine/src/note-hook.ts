import { lstat, open } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { whyRefused } from './data-folder.js'
import { isMissing, readOrdinary } from './files.js'
import { isId } from './ids.js'
import { keepsFailing } from './note-rule.js'
import { NoteStore } from './note-store.js'
import { ANNOUNCEMENT, FAILING_NOTE, REMINDER, stopReason } from './note-text.js'
import { tokensIn } from './run-tokens.js'
import { isObj, limitOf, readSettings, type Settings } from './settings-shape.js'
import { defaultDataDir } from './summaries.js'

const LONGEST_TYPE = 200
const MOST_READ = 5 * 1024 * 1024
interface Options {
  dataDir?: string; now?: () => number
  /** Gets the clean-up that is left to do once the note is given. */
  later?: (work: () => Promise<void>) => void
}

/**
 * What a hook of the plugin prints for what Claude Code gave it, or an empty text: a note, or that the agent has to stop at the limit. It runs inside somebody's session, so whatever is
 * unknown, switched off or goes wrong gives nothing. Names and paths come from outside and are checked before a file is opened.
 */
export async function answer(input: unknown, { dataDir = defaultDataDir(), now = Date.now, later }: Options = {}): Promise<string> {
  try {
    if (!isObj(input)) return ''
    const { hook_event_name: event, agent_id: runId, session_id: session, agent_type: agentType, transcript_path: mainLog } = input
    // Without an agent this is the main session, which gets no notes.
    if (!isId(runId) || !isId(session) || typeof agentType !== 'string' || agentType.length > LONGEST_TYPE) return ''
    if (typeof mainLog !== 'string' || !isAbsolute(mainLog) || basename(mainLog) !== `${session}.jsonl`) return ''
    // A path that isn't complete would lead into the project that Claude Code works on.
    if (!isAbsolute(dataDir)) return ''
    const project = dirname(mainLog), who = { project, agentType, runId }, store = new NoteStore(dataDir, now)
    if (whyRefused(dataDir) !== undefined) return ''
    const settings = await lookAtSettings(dataDir), subagents = join(project, session, 'subagents'), log = join(subagents, `agent-${runId}.jsonl`)
    // Claude Code ends an agent here also when its calls failed or were refused. After PostToolUseFailure it goes on, whatever the hook says.
    // Somebody who hands back is done, and would only lose the report.
    if (event === 'PostToolBatch' && settings.stopAtLimit && Array.isArray(input.tool_calls) && !input.tool_calls.some((c) => isObj(c) && c.tool_name === 'SubagentHandback')) {
      const limit = limitOf(settings, agentType), used = limit === null ? null : await tokensIn(log, join(subagents, 'model-calls', 'calls.jsonl.record'), limit)
      if (limit !== null && used !== null && used > limit) return JSON.stringify({ continue: false, stopReason: stopReason(used, limit) })
    }
    if (!settings.agentNotes) return ''

    const say = (additionalContext: string) => JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext } })
    if (event === 'SubagentStart') return say(await store.remind(who) ? `${ANNOUNCEMENT} ${REMINDER}` : ANNOUNCEMENT)
    if (event !== 'PostToolUseFailure') return ''
    const { tool_use_id: id, tool_name: name, tool_input: toolInput, is_interrupt: isInterrupt } = input
    if (isInterrupt === true || typeof id !== 'string' || typeof name !== 'string' || !isObj(toolInput) || await store.has(who)) return ''
    const lines = await lastLines(log)
    if (!keepsFailing(lines, { id, name, input: toolInput }) || !await store.claim(who)) return ''
    later?.(() => store.cleanUp())
    return say(FAILING_NOTE)
  } catch { return '' }
}

/** Only looks, once: the store of the settings would wait for a file that is in use. Throws when nobody can tell. */
async function lookAtSettings(dataDir: string): Promise<Settings> {
  const path = join(dataDir, 'settings.json')
  let text = '{}'
  try { text = (await readOrdinary(path)).toString() } catch (error) { if (!isMissing(error)) throw error }
  const raw: unknown = JSON.parse(text)
  if (!isObj(raw)) throw new Error('These are no settings')
  return readSettings(raw)
}

/** The end of a log, which is where trouble shows. Without a first line that was cut. */
async function lastLines(path: string): Promise<string[]> {
  if (!(await lstat(path)).isFile()) return []
  const file = await open(path, 'r')
  try {
    // One byte more shows whether a line begins just there.
    const { size } = await file.stat(), from = Math.max(0, size - MOST_READ - 1), buffer = Buffer.allocUnsafe(size - from)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, from + length)
      if (!bytesRead) break
      length += bytesRead
    }
    const lines = buffer.toString('utf8', 0, length).split('\n')
    return from ? lines.slice(1) : lines
  } finally { await file.close() }
}
