import type { Method, Shown } from '@subherd/host/protocol'
import { SIGN_EVERY, type FromPage, type ToPage } from './messages.js'

/** After so many checks in a row without a word, the extension counts as gone. */
const MOST_MISSED = 5

/** The page's side of the connection. VS Code may restart its extensions while the page stays open, and nobody tells the page. */
export class PageLink {
  private last?: Shown
  private lost = false
  private missed = 0
  private readonly listeners = new Set<(shown: Shown) => void>()
  private readonly waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  /** VS Code reloads the page each time the tab is shown. Starting at the time keeps a late answer to an earlier page from reaching this one. */
  private nextId = Date.now()
  /** A run that was asked for before the screens listened. */
  private wanted?: string
  private openRun?: (runId: string) => void
  private addonProblem?: string
  private tellAddon?: (problem?: string) => void

  constructor(private readonly send: (message: FromPage) => void) {
    // This counts checks, not time: after a night asleep or in a window behind others there is one late check, not many missed signs.
    setInterval(() => { if (++this.missed === MOST_MISSED) this.lose() }, SIGN_EVERY)
  }

  hear(message: ToPage): void {
    this.missed = 0
    const wasLost = this.lost
    this.lost = false
    if (message.type === 'shown') this.last = message.shown
    if (message.type === 'shown' || wasLost) this.tell()
    if (message.type === 'reply') {
      const call = this.waiting.get(message.id)
      this.waiting.delete(message.id)
      if (message.failed) call?.reject(new Error('The engine could not answer'))
      else call?.resolve(message.value)
    }
    if (message.type === 'addon') {
      this.addonProblem = message.problem
      this.tellAddon?.(message.problem)
    }
    if (message.type === 'open-run') {
      if (this.openRun) this.openRun(message.runId)
      else this.wanted = message.runId
    }
  }

  call(method: Method, args: unknown[]): Promise<unknown> {
    if (this.lost) return Promise.reject(new Error('The extension is gone'))
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      this.waiting.set(id, { resolve, reject })
      this.send({ type: 'call', id, method, args })
    })
  }

  /** Calls the listener with what is known now, and after every change. */
  onShown(listener: (shown: Shown) => void): () => void {
    this.listeners.add(listener)
    if (this.shown) listener(this.shown)
    return () => { this.listeners.delete(listener) }
  }

  onOpenRun(listener: (runId: string) => void): () => void {
    this.openRun = listener
    if (this.wanted !== undefined) listener(this.wanted)
    this.wanted = undefined
    return () => { this.openRun = undefined }
  }

  /** Calls the listener with what is known now, and after every change. */
  onAddonProblem(listener: (problem?: string) => void): () => void {
    this.tellAddon = listener
    listener(this.addonProblem)
    return () => { this.tellAddon = undefined }
  }

  private get shown(): Shown | undefined { return this.lost ? { ...this.last, connection: 'lost' } : this.last }

  private lose(): void {
    this.lost = true
    for (const { reject } of this.waiting.values()) reject(new Error('The extension is gone'))
    this.waiting.clear()
    this.tell()
  }

  private tell(): void {
    const { shown } = this
    if (shown) for (const listener of this.listeners) listener(shown)
  }
}
