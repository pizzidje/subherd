import type { Call, FromEngine, Shown, ToEngine } from './protocol.js'

const RESTART_AFTER = 500
const GIVE_UP_AFTER = 3
const WITHIN = 60_000

/** The process that runs the engine. Each app has its own way to start one. */
export interface Child {
  send(message: ToEngine): void
  onMessage(listener: (message: FromEngine) => void): void
  onExit(listener: () => void): void
  kill(): void
}

interface Options {
  start(): Child
  onShown(shown: Shown): void
}

/** Keeps the engine process running and remembers the last thing it said. */
export class EngineHost {
  private last: Shown = { connection: 'starting' }
  private process?: Child
  private restart?: ReturnType<typeof setTimeout>
  private crashes: number[] = []
  private nextId = 0
  private readonly waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()

  constructor(private readonly o: Options) {}

  get shown(): Shown { return this.last }

  start(): void {
    if (this.process) return
    // A board from before a stop is old by now.
    const connection = this.last.board ? 'restarting' : 'starting'
    if (this.last.connection !== connection) this.show({ ...this.last, connection, problem: undefined })
    this.launch()
  }

  private launch(): void {
    clearTimeout(this.restart)
    const child = this.o.start()
    this.process = child
    child.onMessage((message) => {
      if (this.process !== child) return
      if (message.type === 'board') return this.show({ ...this.last, connection: 'live', board: message.board })
      if (message.type === 'refused') return this.refused(message.problem)
      if (message.type === 'settings') return this.show({ ...this.last, settings: message.settings })
      const call = this.waiting.get(message.id)
      this.waiting.delete(message.id)
      if (message.failed) call?.reject(new Error('The engine could not answer'))
      else call?.resolve(message.value)
    })
    child.onExit(() => { if (this.process === child) this.crashed() })
  }

  stop(): void {
    clearTimeout(this.restart)
    const child = this.process
    this.process = undefined
    this.refuseWaiting()
    child?.kill()
  }

  retry(): void {
    if (this.last.connection !== 'failed') return
    this.crashes = []
    this.show({ ...this.last, connection: 'restarting', problem: undefined })
    this.launch()
  }

  call(call: Call): Promise<unknown> {
    const child = this.process
    if (!child) return Promise.reject(new Error('The engine is not running'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      try { child.send({ ...call, id }) } catch {
        this.waiting.delete(id)
        reject(new Error('The engine could not be reached'))
      }
    })
  }

  private crashed(): void {
    this.process = undefined
    this.refuseWaiting()
    const now = Date.now()
    this.crashes = [...this.crashes.filter((at) => now - at < WITHIN), now]
    const failed = this.crashes.length >= GIVE_UP_AFTER
    this.show({ ...this.last, connection: failed ? 'failed' : 'restarting' })
    if (!failed) this.restart = setTimeout(() => this.launch(), RESTART_AFTER)
  }

  /** The next engine would refuse for the same reason, so none is started until somebody asks for it. */
  private refused(problem: string): void {
    this.stop()
    this.show({ ...this.last, connection: 'failed', problem })
  }

  private refuseWaiting(): void {
    for (const { reject } of this.waiting.values()) reject(new Error('The engine stopped'))
    this.waiting.clear()
  }

  private show(shown: Shown): void {
    this.last = shown
    this.o.onShown(shown)
  }
}
