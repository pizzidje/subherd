import { readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { CompactionLog, type Compaction } from './compactions.js'
import { LiveLog } from './live-run.js'
import { totalOf } from './tokens.js'

/**
 * All tokens of one run so far, counted from its log the way the app does. Null when nobody can tell.
 * A copied conversation shares its messages with another log, and then a compaction may be the other one's. So where only
 * compactions take the run over `limit`, those that could belong to another log don't count: in doubt nobody is stopped.
 */
export async function tokensIn(log: string, compactions: string, limit = Infinity): Promise<number | null> {
  const run = new LiveLog(log), others = new CompactionLog(compactions), mine: Compaction[] = []
  await Promise.all([run.read(), others.read()])
  if (run.failed || run.unreadable) return null
  const own = totalOf(run.getTotals().tokens)
  others.assign([{ addCompaction: (c) => run.addCompaction(c) && mine.push(c) > 0 }])
  const all = totalOf(run.getTotals().tokens)
  return own <= limit && all > limit && await isShared(mine, log) ? own : all
}

async function isShared(compactions: Compaction[], log: string): Promise<boolean> {
  const folder = dirname(log), logs = (await readdir(folder)).filter((name) => /^agent-.*\.jsonl$/.test(name)).map((name) => join(folder, name))
  for (const path of [...logs, `${dirname(folder)}.jsonl`]) {
    if (path === log) continue
    const other = new LiveLog(path)
    await other.read()
    if (compactions.some((c) => other.addCompaction(c))) return true
  }
  return false
}
