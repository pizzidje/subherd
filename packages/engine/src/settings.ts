import { join } from 'node:path'
import { isMissing, readOrdinary, stampOf, whenFree, writePrivately } from './files.js'
import { withLock } from './lock.js'
import { Retries } from './retries.js'
import { applyPatch, isObj, readSettings, withoutNotes, type Settings, type SettingsPatch } from './settings-shape.js'

/** The user's choices, shared by every version of the app that runs on this computer. */
export class SettingsStore {
  private readonly file: string
  private readonly lock: string
  /** What the file held when it was last in order. Empty when there was no file. */
  private good: Record<string, unknown> = {}
  private readonly retries: Retries
  constructor(private readonly dataDir: string, now: () => number = Date.now) {
    this.retries = new Retries(now)
    this.file = join(dataDir, 'settings.json')
    this.lock = join(dataDir, 'settings.lock')
  }

  /** Another text when there may be something new to read, or when it is time to try again. */
  async stamp(): Promise<string> { return this.retries.stamp(await stampOf(this.file)) }

  /** The settings to start with: the defaults without notes when the file can't be read. It stays where it is, because other copies follow it. */
  async load(): Promise<Settings> { return await this.reload() ?? withoutNotes(readSettings({})) }

  /** The settings in the file now, or null when it can't be read. Someone may be halfway through editing it, so it stays where it is. */
  async reload(): Promise<Settings | null> {
    try {
      const mistake = await this.look()
      this.retries.worked()
      return mistake ? null : readSettings(this.good)
    } catch { return null }
  }

  /** Changes only the fields given, on top of what is in the file now, so another copy's changes survive. A file with a mistake is saved elsewhere and replaced by the last good settings, without notes. One that can't be read can't be saved either, so then nothing changes. */
  change(patch: SettingsPatch): Promise<Settings> {
    return withLock(this.lock, async (stillMine) => {
      const mistake = await this.look()
      // A copy, because other copies of the app may look at any time, and the write below may fail.
      if (mistake) await writePrivately(join(this.dataDir, 'settings.damaged.json'), mistake)
      const raw = this.good
      const old = readSettings(raw)
      const settings = applyPatch(mistake ? withoutNotes(old) : old, patch)
      // Fields this version doesn't know are kept for the newer version that wrote them.
      const changed = { ...raw, ...settings }
      await stillMine()
      await writePrivately(this.file, JSON.stringify(changed, null, 2))
      this.good = changed
      // Not before: when the write fails, nobody gets what was read, so the next try is still needed.
      this.retries.worked()
      return settings
    })
  }

  /** Remembers what is in the file. When it has a mistake, gives its bytes instead. Throws when it can't be read. */
  private async look(): Promise<Buffer | null> {
    let bytes: Buffer
    try { bytes = await whenFree(() => readOrdinary(this.file)) } catch (error) {
      if (!isMissing(error)) { this.retries.failed(); throw error }
      this.good = {}
      return null
    }
    try {
      const raw: unknown = JSON.parse(bytes.toString())
      if (!isObj(raw)) return bytes
      this.good = raw
      return null
    } catch { return bytes }
  }
}
