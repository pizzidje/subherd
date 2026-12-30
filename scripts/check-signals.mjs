// Counts how often each feedback rule would have spoken up in past rounds, to see whether it is worth hearing.
// Prints numbers and tool kinds only, never content. Reads logs and writes nothing.
import { join } from 'node:path'
import { LiveRun } from '../packages/engine/dist/live-run.js'
import { defaultClaudeDir, discover } from '../packages/engine/dist/discover.js'
import { signalsOf } from '../packages/engine/dist/feedback.js'
import { STUCK_AFTER } from '../packages/engine/dist/thresholds.js'
import { usualUse } from '../packages/engine/dist/usual.js'

const runs = []
for (const session of await discover(defaultClaudeDir())) {
  for (const found of session.runs) {
    const run = new LiveRun(found.id, session.id, found.metaPath, found.log.path)
    await run.update(found)
    await run.log.read()
    const summary = run.summary('', Date.now())
    if (summary) runs.push({ rounds: run.log.tracker.rounds, summary })
  }
}
const past = runs.flatMap((r) => r.summary.rounds)
const usual = new Map([...new Set(past.map((r) => r.agentType))].map((t) => [t, usualUse(past, t)]))

/** Whether nothing happened, or one call ran, for long enough that the live rule would have spoken up. */
function wasStuck(round) {
  if (round.toolCalls.some((c) => (c.endedAt ?? c.startedAt) - c.startedAt >= STUCK_AFTER)) return true
  const times = [round.startedAt, ...round.responses.map((r) => r.at), ...round.toolCalls.flatMap((c) => [c.startedAt, c.endedAt ?? c.startedAt]), round.closedAt ?? round.lastActivityAt].sort((a, b) => a - b)
  return times.some((t, i) => i > 0 && t - times[i - 1] >= STUCK_AFTER)
}

const counts = {}, tools = {}
let any = 0
for (const { rounds, summary } of runs) {
  for (const round of rounds) {
    const found = signalsOf(round, { status: 'finished', now: Date.now(), usual: usual.get(summary.agentType), limit: null, runTokens: 0 })
    const names = new Set([...found.map((f) => f.signal), ...(wasStuck(round) ? ['stuck'] : [])])
    if (names.size) any++
    for (const n of names) counts[n] = (counts[n] ?? 0) + 1
    for (const f of found) {
      const name = round.toolCalls.find((c) => c.id === f.callIds[0])?.name
      if (name) { const key = `${f.signal}: ${name.startsWith('mcp__') ? 'connected tool' : name}`; tools[key] = (tools[key] ?? 0) + 1 }
    }
  }
}
const share = (n) => `${n} of ${past.length} rounds (${((n / past.length) * 100).toFixed(1)}%)`
for (const s of ['command-failing', 'repeating', 'rereading', 'stuck', 'heavy-use']) console.log(`${s}: ${share(counts[s] ?? 0)}`)
console.log(`any of them: ${share(any)}`)
console.log('findings by tool:', tools)
