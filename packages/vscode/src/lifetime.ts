type Part = 'tab' | 'list'

const ASK_EVERY = 20_000
/** After so many looks in a row at a question without an answer, the window counts as gone. */
const MOST_MISSED = 3

/**
 * Runs the engine while the tab or the list can be seen, and a little longer, so that a short look elsewhere costs nothing.
 *
 * When a window on another computer is closed by force or loses its connection, VS Code keeps its extensions running for up to three
 * hours, in case it comes back, and tells them nothing. So such a window gets a question from time to time. While nobody is connected
 * VS Code keeps the question, and delivers it when the same window is back: the late answer then starts the engine again.
 */
export class Lifetime {
  private readonly visible = new Set<Part>()
  private running = false
  private disposed = false
  private ending?: ReturnType<typeof setTimeout>
  /** The window didn't answer, whatever it showed last. */
  private gone = false
  /** There is never more than one open question, however long the window is away. */
  private asking = false
  /** This counts looks, not time: after a sleep there is one late look, not many missed answers. */
  private missed = 0
  private looks?: ReturnType<typeof setInterval>

  /** `ask` is only for a window that can go away without a word. */
  constructor(private readonly engine: { start(): void; stop(): void }, private readonly graceMs = 60_000, private readonly ask?: () => PromiseLike<unknown>) {}

  show(who: Part, visible: boolean): void {
    if (this.disposed) return
    if (!visible) {
      this.visible.delete(who)
      if (this.running && !this.visible.size) this.ending ??= setTimeout(() => this.stop(), this.graceMs)
      return
    }
    this.visible.add(who)
    clearTimeout(this.ending)
    this.ending = undefined
    this.start()
  }

  dispose(): void {
    this.disposed = true
    this.stop()
    clearInterval(this.looks)
  }

  private start(): void {
    this.gone = false
    if (this.running) return
    this.running = true
    this.missed = 0
    clearInterval(this.looks)
    if (this.ask) this.looks = setInterval(() => this.look(), ASK_EVERY).unref()
    this.engine.start()
  }

  private look(): void {
    if (this.asking) {
      if (++this.missed !== MOST_MISSED) return
      this.gone = true
      return this.stop()
    }
    this.asking = true
    this.missed = 0
    // VS Code also refuses open questions when it ends its extensions, so only an answer means that the window is there.
    this.ask!().then(() => { this.asking = false; this.answered() }, () => { this.asking = false })
  }

  private answered(): void {
    if (this.disposed || !this.gone) return
    this.gone = false
    clearInterval(this.looks)
    if (this.visible.size) this.start()
  }

  private stop(): void {
    clearTimeout(this.ending)
    this.ending = undefined
    if (!this.running) return
    this.running = false
    // While the window is gone they go on, because a refused question has to be asked again.
    if (!this.gone) clearInterval(this.looks)
    this.engine.stop()
  }
}
