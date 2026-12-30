import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readOrdinary } from './files.js'
import { isId } from './ids.js'
import { parseRow } from './rows.js'
import type { RunMeta } from './status.js'
import { shorten } from './words.js'

export interface FoundFile { path: string; changedAt: number }
export interface FoundRun { id: string; log: FoundFile; metaPath: string; metaChangedAt: number }
export interface FoundSession { id: string; projectDir: string; mainLog?: FoundFile; compactions: FoundFile; runs: FoundRun[]; changedAt: number }

export const defaultClaudeDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')

const list = (dir: string) => readdir(dir, { withFileTypes: true }).catch(() => [])
const changedAt = (path: string) => stat(path).then((s) => s.mtimeMs, () => 0)

/** Finds every session that has a log or subagents. Only looks at names and times, not contents. */
export async function discover(claudeDir: string): Promise<FoundSession[]> {
  const projects = join(claudeDir, 'projects')
  const dirs = (await list(projects)).filter((d) => d.isDirectory())
  return (await Promise.all(dirs.map((d) => sessionsIn(join(projects, d.name))))).flat()
}

async function sessionsIn(projectDir: string): Promise<FoundSession[]> {
  const entries = await list(projectDir)
  const logs = new Set(entries.filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => e.name.slice(0, -'.jsonl'.length)))
  const ids = new Set([...logs, ...entries.filter((e) => e.isDirectory()).map((e) => e.name)].filter(isId))
  const found = await Promise.all([...ids].map(async (id): Promise<FoundSession> => {
    const mainPath = join(projectDir, `${id}.jsonl`)
    const mainLog = logs.has(id) ? { path: mainPath, changedAt: await changedAt(mainPath) } : undefined
    const subagents = join(projectDir, id, 'subagents')
    const compactionPath = join(subagents, 'model-calls', 'calls.jsonl.record')
    const [runs, compactedAt] = await Promise.all([runsIn(subagents), changedAt(compactionPath)])
    return { id, projectDir, mainLog, compactions: { path: compactionPath, changedAt: compactedAt }, runs, changedAt: Math.max(mainLog?.changedAt ?? 0, ...runs.map((r) => r.log.changedAt)) }
  }))
  return found.filter((s) => s.mainLog || s.runs.length)
}

async function runsIn(dir: string): Promise<FoundRun[]> {
  const entries = await list(dir)
  return Promise.all(entries.flatMap((e) => {
    const id = e.isFile() ? /^agent-(.+)\.jsonl$/.exec(e.name)?.[1] : undefined
    if (!isId(id)) return []
    const path = join(dir, e.name)
    const metaPath = join(dir, `agent-${id}.meta.json`)
    return [Promise.all([changedAt(path), changedAt(metaPath)]).then(([log, meta]) => ({ id, log: { path, changedAt: log }, metaPath, metaChangedAt: meta }))]
  }))
}

/** A missing or half-written file gives an "unknown agent"; it's read again when the file changes. */
export async function readMeta(path: string): Promise<RunMeta> {
  // File times can come back a fraction of a millisecond early, while log times are whole milliseconds.
  const updatedAt = Math.round(await changedAt(path))
  let raw: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse((await readOrdinary(path)).toString())
    if (typeof parsed === 'object' && parsed !== null) raw = parsed as Record<string, unknown>
  } catch { /* handled by the defaults below */ }
  const text = (v: unknown) => (typeof v === 'string' && v ? shorten(v) : undefined)
  return {
    agentType: text(raw.agentType) ?? 'unknown agent', isBuiltIn: raw.isBuiltIn === true, description: text(raw.description) ?? '',
    model: text(raw.model), parentAgentId: text(raw.parentAgentId),
    finished: raw.finished === true, stoppedByUser: raw.stoppedByUser === true, updatedAt,
  }
}

/** The folder a log says it was started in, from its first part only: a main log can be very large. */
export async function readCwd(path: string): Promise<string | undefined> {
  let file
  try {
    file = await open(path, 'r')
    const { buffer, bytesRead } = await file.read(Buffer.alloc(1024 * 1024), 0, null, 0)
    for (const line of buffer.toString('utf8', 0, bytesRead).split('\n')) {
      const cwd = parseRow(line)?.cwd
      if (cwd) return cwd
    }
  } catch { /* the caller has another way to name the project */ } finally { await file?.close() }
  return undefined
}
