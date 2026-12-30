import { parseRow } from './rows.js'
import { FAILED_TIMES } from './thresholds.js'
import { fingerprintOf } from './tracker.js'
import type { ToolUse } from './types.js'

export interface FailedCall { id: string; name: string; input: Record<string, unknown> }

const LOOKING = new Set(['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'ToolSearch', 'TodoWrite'])
const LOOKING_COMMAND = /^(?:(?:ls|cat|head|tail|grep|rg|wc|pwd|echo|which|cd|sort|stat|file|tree|sleep|true)|git\s+(?:status|log|diff|show))(?!\S)/
/** Signs with which a command can write or start something else. */
const DOUBTFUL = /[<>`(){}]/
/** Options that can write or run something, such as `sort -o`. That also hits harmless ones, such as `grep -o`. */
const DOUBTFUL_OPTION = /(?:^|\s)(?:-(?!-)\S*o|--(?:o|(?:pre|hostname-bin)(?![\w-])))/

/** Whether a call surely changed nothing. What can't be told may have, because a needless note disturbs and a missed one harms nobody. */
function onlyLooks({ name, input: { command } }: ToolUse): boolean {
  if (LOOKING.has(name)) return true
  if ((name !== 'Bash' && name !== 'PowerShell') || typeof command !== 'string' || DOUBTFUL.test(command) || command.replaceAll('&&', '').includes('&')) return false
  const parts = command.split(/&&|\|\||[;|\r\n]/).map((part) => part.trim()).filter(Boolean)
  // Quotes and backslashes can stand anywhere in an option.
  return parts.length > 0 && parts.every((part) => LOOKING_COMMAND.test(part) && !DOUBTFUL_OPTION.test(part.replace(/["'\\]/g, '')))
}

/**
 * Whether this call, which has just failed, has now failed too often since the agent last did something else that may have helped.
 * Stricter than the suggestions on the screen. The log may not have the call yet, and no answer yet to calls sent together with it.
 */
export function keepsFailing(lines: Iterable<string>, call: FailedCall): boolean {
  const fingerprint = fingerprintOf(call), isSame = (use: ToolUse) => use.name === call.name && fingerprintOf(use) === fingerprint
  const waiting = new Map<string, ToolUse>(), answered = new Set<string>()
  let failed = new Set<string>()
  for (const line of lines) {
    const row = parseRow(line)
    if (row?.kind === 'prompt' && !row.automatic) { failed = new Set(); waiting.clear() }
    // The same row can be written twice.
    else if (row?.kind === 'response') { for (const use of row.toolUses) if (!answered.has(use.id)) waiting.set(use.id, use) }
    else if (row?.kind === 'tool-results') for (const { id, isError } of row.results) {
      if (answered.has(id)) continue
      const use = waiting.get(id)
      waiting.delete(id)
      answered.add(id)
      if (!isError) { if (!use || isSame(use) || !onlyLooks(use)) failed = new Set() }
      else if (use && isSame(use)) failed.add(id)
    }
  }
  if (failed.add(call.id).size < FAILED_TIMES) return false
  // One without an answer may have changed something by now.
  return [...waiting.values()].every((use) => use.id === call.id || isSame(use) || onlyLooks(use))
}
