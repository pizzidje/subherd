import { createHash } from 'node:crypto'
import { access, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readOrdinary } from './files.js'
import { isId } from './ids.js'
import { PERIOD, SAME_PROBLEM_RUNS } from './thresholds.js'

interface Who { project: string; agentType: string; runId: string }

const isRecord = (name: string) => isId(/^[0-9a-f]{16}-(.+)\.json$/.exec(name)?.[1])
/** Beside a record whose reminder was given. */
const TOLD = '.told'
const DAY = 24 * 60 * 60_000

/** Which runs got a note: a small file for each, without any text. Nothing here throws or waits, because it runs inside somebody's session. */
export class NoteStore {
  readonly dir: string
  constructor(dataDir: string, private readonly now: () => number = Date.now) { this.dir = join(dataDir, 'notes') }

  has(who: Who): Promise<boolean> { return access(join(this.dir, nameOf(who))).then(() => true, () => false) }

  /** True for one caller only, who then gives the note. When the record can't be written, nobody may. */
  async claim(who: Who): Promise<boolean> {
    try {
      await mkdir(this.dir, { recursive: true, mode: 0o700 })
      await create(join(this.dir, nameOf(who)), JSON.stringify({ version: 1, at: this.now() }))
      return true
    } catch { return false }
  }

  /** Whether this run starts with the reminder: once for each note, and always when several runs got one. */
  async remind(who: Who): Promise<boolean> {
    try {
      const own = nameOf(who), others = (await this.records()).filter((name) => name.startsWith(`${keyOf(who)}-`) && name !== own)
      const recent: string[] = []
      for (const name of others) if (!await this.isOld(name).catch(() => true)) recent.push(name)
      if (recent.length >= SAME_PROBLEM_RUNS) return true
      for (const name of recent) if (await create(join(this.dir, name + TOLD), '').then(() => true, () => false)) return true
    } catch { /* No folder yet, or one that can't be read. */ }
    return false
  }

  /** Deletes old records. It can take its time, so whoever claimed gives the note first. */
  async cleanUp(): Promise<void> {
    for (const name of await this.records().catch(() => [])) {
      if (!await this.isOld(name).catch(() => false)) continue
      // The mark first: without its record nobody would find it again. One that can't be deleted has to wait for the next time.
      try { for (const file of [name + TOLD, name]) await rm(join(this.dir, file), { force: true }) } catch { /* The others can still go. */ }
    }
  }

  private async records(): Promise<string[]> {
    return (await readdir(this.dir, { withFileTypes: true })).filter((e) => e.isFile() && isRecord(e.name)).map((e) => e.name)
  }

  /** Also when its time is more than a day ahead: then a clock was wrong, and it would stay for ever. */
  private async isOld(name: string): Promise<boolean> {
    const path = join(this.dir, name), text = (await readOrdinary(path)).toString()
    let at: unknown
    try { at = (JSON.parse(text) as { at?: unknown } | null)?.at } catch { /* The disk was full, for example. */ }
    const age = this.now() - (typeof at === 'number' ? at : (await stat(path)).mtimeMs)
    return age > PERIOD || age < -DAY
  }
}

const keyOf = ({ project, agentType }: Who) => createHash('sha256').update(JSON.stringify([project, agentType])).digest('hex').slice(0, 16)
const nameOf = (who: Who) => `${keyOf(who)}-${who.runId}.json`
/** Fails when the file is there already, so only one of several gets it. */
const create = (path: string, text: string) => writeFile(path, text, { flag: 'wx', mode: 0o600 })
