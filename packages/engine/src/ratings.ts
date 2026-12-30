import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isMissing, readOrdinary, stampOf, whenFree, writePrivately } from './files.js'
import { Retries } from './retries.js'
import { isObj } from './settings-shape.js'

export type Rating = 'up' | 'down'
export interface Rated { agentType: string; rating: Rating }

/** The user's thumbs, one file per run, so two copies of the app never overwrite each other's. */
export class RatingStore {
  private readonly dir: string
  /** What each file held when it was last read or written. */
  private known = new Map<string, [string, Rated]>()
  private readonly retries: Retries
  constructor(dataDir: string, now: () => number = Date.now) {
    this.retries = new Retries(now)
    this.dir = join(dataDir, 'ratings')
  }

  /** Another text when there may be something new to read, or when it is time to try again. Every rating is a new file, so the folder tells. */
  async stamp(): Promise<string> { return this.retries.stamp(await stampOf(this.dir)) }

  /** What can't be read at the moment stays as it was. */
  async load(): Promise<Map<string, Rated>> {
    let failed = false
    const names = await whenFree(() => readdir(this.dir)).catch((error) => {
      if (isMissing(error)) return []
      failed = true
      return [...this.known.keys()]
    })
    const all = await Promise.all(names.filter((f) => f.endsWith('.json')).map(async (f): Promise<[string, [string, Rated]][]> => {
      const rated = await this.read(f).catch(() => { failed = true; return this.known.get(f) })
      return rated ? [[f, rated]] : []
    }))
    if (failed) this.retries.failed(); else this.retries.worked()
    this.known = new Map(all.flat())
    return new Map(this.known.values())
  }

  /** Null when it holds no rating. Throws when it can't be read. */
  private async read(name: string): Promise<[string, Rated] | null> {
    let text: string
    try { text = (await whenFree(() => readOrdinary(join(this.dir, name)))).toString() } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
    try {
      const raw: unknown = JSON.parse(text)
      if (!isObj(raw) || typeof raw.runId !== 'string' || typeof raw.agentType !== 'string' || (raw.rating !== 'up' && raw.rating !== 'down')) return null
      return [raw.runId, { agentType: raw.agentType, rating: raw.rating }]
    } catch { return null }
  }

  /** Null takes the rating back. */
  async rate(runId: string, agentType: string, rating: Rating | null): Promise<void> {
    const name = `${encodeURIComponent(runId)}.json`, path = join(this.dir, name)
    if (rating) {
      await writePrivately(path, JSON.stringify({ runId, agentType, rating, ratedAt: Date.now() }))
      this.known.set(name, [runId, { agentType, rating }])
    } else {
      await rm(path, { force: true })
      this.known.delete(name)
    }
  }
}
