const WAITS = [1_000, 2_000, 4_000, 8_000, 30_000]
/** Looks come about once a second. One that comes a moment early counts, or its try would have to wait for the next. */
const EARLY = 100

/**
 * When to read again what could not be read: after 1, 2, 4 and 8 seconds, and then every 30. Somebody may keep a file in use for hours,
 * and each try can take half a second. This only says when, so what the user changes never waits for the next try. It can wait for
 * one that is going on, because the dashboard does one thing after the other.
 */
export class Retries {
  private files?: string
  private failures = 0
  private failedAt?: number
  /** How many waits are over. */
  private over = 0
  constructor(private readonly now: () => number) {}

  /** Another text when the files have changed, whose stamp this is, and once at the end of each wait. */
  stamp(files: string): string {
    if (files !== this.files) {
      // Worth reading at once, and soon again if that fails.
      this.files = files
      this.start()
    }
    return `${files} ${this.over + Number(this.isDue())}`
  }

  /** Something could not be read. During a wait this changes nothing. */
  failed(): void {
    if (this.failedAt !== undefined && !this.isDue()) return
    this.endWait()
    this.failures++
    this.failedAt = this.now()
  }

  worked(): void {
    this.endWait()
    this.start()
  }

  private start(): void {
    this.failures = 0
    this.failedAt = undefined
  }

  private endWait(): void { if (this.isDue()) this.over++ }

  /** Also when the clock was set back since, or that could take hours. */
  private isDue(): boolean {
    return this.failedAt !== undefined && Math.abs(this.now() - this.failedAt) >= WAITS[Math.min(this.failures, WAITS.length) - 1]! - EARLY
  }
}
