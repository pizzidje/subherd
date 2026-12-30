import { emitKeypressEvents, type Interface } from 'node:readline'
import { isOver, type Dashboard, type Rating, type RunDetails } from '@subherd/engine'
import type { Depth } from './colour.js'
import { draw } from './draw.js'
import type { Grid } from './grid.js'
import { click, press, startModel, update, withDetails, type Action, type Key, type Model } from './model.js'
import { MOUSE_OFF, MOUSE_ON, OLD_START, reportReader, type Mouse } from './mouse.js'
import { changes, redraw } from './screen.js'

export interface Io { stdin: NodeJS.ReadStream; stdout: NodeJS.WriteStream; dashboard: Dashboard; /** Mascots don't move. */ still: boolean; /** Clicks and the wheel work, and the terminal no longer uses them to mark text. */ mouse: boolean; /** What the user types to run the app. */ command?: string }

const EVERY = 1_000
/** How long to wait for the rest of an arrow key, which starts like Escape. */
const ESCAPE_AFTER = 50
/** A second click at the same place within this time belongs to the first. */
const DOUBLE_CLICK = 400
/** How long the signs of a mouse report in the older form may take. */
const OLD_REPORT = 100
/** How long to wait for the button to be let go after a click on "q quit". */
const RELEASE = 250
const NOT_SAVED = 'Could not save that change.', NOT_READ = 'Could not read this run.'

/** The app's keys by the names Node gives them. */
const KEYS: Record<string, Key> = {
  up: 'up', down: 'down', left: 'left', right: 'right', home: 'home', end: 'end', pageup: 'pageup', pagedown: 'pagedown', return: 'enter', enter: 'enter', escape: 'escape',
  f: 'f', u: 'u', d: 'd', x: 'x', z: 'z', o: 'o', q: 'q',
}
/** Bracketed paste: the terminal marks what is pasted, so that it doesn't act as keys. */
const PASTE_ON = '\x1b[?2004h', PASTE_OFF = '\x1b[?2004l'

interface Pressed { name?: string; sequence?: string; ctrl?: boolean; meta?: boolean }

/** Some terminals don't know their size, or say 0. */
const sizeOf = ({ columns, rows }: NodeJS.WriteStream) => ({ width: columns || 80, height: rows || 24 })

/** Shows the dashboard until the user quits. Whatever ends it, the terminal is usable again before anything else happens. */
export async function runTerminal({ stdin, stdout, dashboard, still, mouse, command }: Io): Promise<void> {
  let model = startModel(sizeOf(stdout), command)
  /** The seconds so far, for what moves. */
  let beat = 0
  /** What the terminal shows now. Undefined when that isn't known. */
  let shown: { picture: Grid; lines: string[] } | undefined
  /** The details being read, so that late ones for another run are ignored. */
  let reading: symbol | undefined
  /** The newest save of each run's rating. */
  const ratings = new Map<string, symbol>()
  /** When the last pasted letter came, and whether Ctrl+C was among them. Undefined outside a paste. */
  let paste: { at: number; interrupted: boolean } | undefined
  let readReport = reportReader()
  /** When the last report in the older form began. */
  let oldReportAt: number | undefined
  /** The last click, if it hit something. Undefined when something else came after it. */
  let clicked: { at: number; x: number; y: number; isPage: boolean } | undefined
  let timer: NodeJS.Timeout | undefined, waiting: NodeJS.Timeout | undefined, retry: NodeJS.Timeout | undefined
  /** Nothing is shown and no key counts any more. */
  let over = false
  /** The shell gets the keys again. */
  let free = false
  let resolve!: () => void, reject!: (error: unknown) => void
  const ended = new Promise<void>((yes, no) => { resolve = yes; reject = no })

  function leaveScreen(): void {
    if (over) return
    over = true
    clearInterval(timer)
    clearTimeout(retry)
    // This comes first, because the other step fails when the window is gone.
    stdout.write(`${mouse ? MOUSE_OFF : ''}${PASTE_OFF}\x1b[?25h\x1b[?1049l`)
    stdout.off('resize', onResize).off('drain', show)
  }
  function restore(): void {
    leaveScreen()
    if (free) return
    free = true
    clearTimeout(waiting)
    try { stdin.setRawMode(false) } catch { /* there is no terminal left to set */ }
    stdin.off('keypress', onKey).off('keypress', onRelease).off('end', quit).off('error', quit).pause()
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.off(signal, quit)
  }
  function quit(): void { restore(); resolve() }
  function fail(error: unknown): void { restore(); reject(error) }
  /** The button is still down after a click. Its release would end up in the shell, so it is read before the shell gets the keys. */
  function quitByClick(): void {
    leaveScreen()
    waiting = setTimeout(quit, RELEASE)
    stdin.on('keypress', onRelease)
  }
  function onRelease(_text: string | undefined, { sequence = '' }: Pressed): void {
    const report = readReport(sequence)
    if (typeof report === 'object' && report.does === 'release') quit()
  }
  /** Errors in here would otherwise be lost, or end the app with the terminal still changed. */
  const guarded = <A extends unknown[]>(action: (...args: A) => void) => (...args: A): void => {
    if (over) return
    try { action(...args) } catch (error) { fail(error) }
  }

  const show = guarded(() => {
    // A slow connection gets the newest picture when it is ready, not all of them.
    if (stdout.writableNeedDrain) return
    const picture = draw(model, Date.now(), beat, still, mouse), lines = picture.lines(stdout.getColorDepth() as Depth)
    const output = shown ? changes(shown.lines, lines) : redraw(lines)
    shown = { picture, lines }
    // The marks around it ask the terminal to show everything at once.
    if (output) stdout.write(`\x1b[?2026h${output}\x1b[?2026l`)
  })

  function save(saving: Promise<void>, { saved = (m) => m, failed = (m) => m }: { saved?: (m: Model) => Model; failed?: (m: Model) => Model } = {}): void {
    saving.then(() => { model = saved(model); if (model.place === 'details') read(true) }, () => { model = { ...failed(model), message: NOT_SAVED } }).then(show)
  }
  function rate(runId: string, rating: Rating | null): void {
    const own = Symbol()
    ratings.set(runId, own)
    /** From here on the saved rating counts again, unless a newer one is on its way. */
    const settled = (m: Model): Model => {
      if (ratings.get(runId) !== own) return m
      ratings.delete(runId)
      const saving = new Map(m.saving)
      saving.delete(runId)
      return { ...m, saving }
    }
    // The board has the new rating by now, but the details only after the next read.
    save(dashboard.rate(runId, rating), { saved: (m) => settled(m.details?.id === runId ? { ...m, details: { ...m.details, rating: rating ?? undefined } } : m), failed: settled })
  }
  function read(again = false, isRetry = false): void {
    if (reading && !again) return
    const { place, selected: runId, find } = model
    if (place !== 'details' || runId === undefined) return
    clearTimeout(retry)
    const own = reading = Symbol()
    const done = (change: () => Model, isMissed = false) => guarded(() => {
      if (reading !== own) return
      reading = undefined
      // A finished run is otherwise not read again, so what changed would stay hidden.
      if (isMissed && !isRetry) retry = setTimeout(guarded(() => read(true, true)), EVERY)
      if (model.place === 'details') { model = change(); show() }
    })
    dashboard.getDetails(runId, find ?? []).then((details) => done(() => withDetails(model.message === NOT_READ ? { ...model, message: undefined } : model, details))(), done(() => (model.details ? model : { ...model, message: NOT_READ }), true))
  }
  function act(action: Action, before: Model): void {
    switch (action.do) {
      case 'quit': quit(); break
      case 'details': read(true); break
      case 'rate': rate(action.runId, action.rating); break
      case 'dismiss': save(dashboard.dismiss(action.itemId, action.dismissed), { failed: (m) => ({ ...m, dismissed: before.dismissed }) }); break
      case 'close-offer': save(dashboard.changeSettings({ addonOfferClosed: true }))
    }
  }

  function take({ model: next, action }: ReturnType<typeof press>): void {
    const before = model
    model = next
    if (action) act(action, before)
    show()
  }
  function onMouse({ does, x, y }: Mouse): void {
    if (does === 'release') return
    if (does !== 'click') { clicked = undefined; take(press(model, does)); return }
    const target = shown?.picture.targetAt(x, y), at = performance.now()
    // Turning pages does no harm, so one page after another counts however fast.
    const isPage = target?.kind === 'hint' && (target.key === 'pageup' || target.key === 'pagedown')
    const isSecond = clicked && at - clicked.at < DOUBLE_CLICK && y === clicked.y && Math.abs(x - clicked.x) <= 1
    if (isSecond && !(isPage && clicked?.isPage)) return
    clicked = target && { at, x, y, isPage }
    if (!target) return
    const result = click(model, target)
    if (result.action?.do === 'quit') quitByClick()
    else take(result)
  }

  const onKey = guarded((_text: string | undefined, { name = '', sequence = '', ctrl, meta }: Pressed) => {
    if (mouse && !paste) {
      // Node takes an Escape and the report right after it for one key.
      const isBoth = sequence.startsWith('\x1b\x1b['), sign = isBoth ? sequence.slice(1) : sequence, now = performance.now()
      if (oldReportAt !== undefined && now - oldReportAt > OLD_REPORT) { readReport = reportReader(); oldReportAt = undefined }
      if (sign === OLD_START) oldReportAt = now
      const report = readReport(sign)
      if (report && isBoth) { clicked = undefined; take(press(model, 'escape')) }
      if (typeof report === 'object') onMouse(report)
      if (report) return
    }
    clicked = undefined
    const isInterrupt = ctrl && name === 'c'
    if (name === 'paste-start') { paste = { at: Date.now(), interrupted: false }; return }
    if (paste && name !== 'paste-end') {
      // One can be part of the text. Whoever presses it again wants to get out.
      if (!isInterrupt) paste.at = Date.now()
      else if (paste.interrupted) quit()
      else paste.interrupted = true
      return
    }
    paste = undefined
    if (isInterrupt) { quit(); return }
    const key = Object.hasOwn(KEYS, name) ? KEYS[name]! : undefined
    if (!key || ctrl || (meta && key !== 'escape')) return
    take(press(model, key))
  })
  const onResize = guarded(() => { model = update(model, { size: sizeOf(stdout) }); shown = undefined; show() })
  /** A finished run can get another round. */
  const isLive = (run: RunDetails | null | undefined) => run === undefined || (run !== null && (!isOver(run.status) || model.board?.projects.some((p) => p.running.some((c) => c.id === run.id && !c.over))))
  const onSecond = guarded(() => {
    beat++
    // The end of a paste can get lost, and then no key would work again.
    if (paste && Date.now() - paste.at >= EVERY) paste = undefined
    if (isLive(model.details)) read()
    show()
  })

  // Stays for good: a window that is gone also refuses the last words.
  stdout.on('error', quit)
  process.on('uncaughtException', fail)
  try {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, quit)
    stdout.on('resize', onResize).on('drain', show)
    emitKeypressEvents(stdin, { escapeCodeTimeout: ESCAPE_AFTER } as unknown as Interface)
    stdin.on('keypress', onKey).on('end', quit).on('error', quit)
    stdout.write(`\x1b[?1049h\x1b[?25l${PASTE_ON}${mouse ? MOUSE_ON : ''}`)
    stdin.setRawMode(true)
    stdin.resume()
    show()
    // The first drawing can already have failed.
    if (!over) {
      timer = setInterval(onSecond, EVERY)
      dashboard.onSettings(guarded((settings) => { model = update(model, { settings }); show() }))
      dashboard.onBoard(guarded((board) => {
        // Finished runs are otherwise not read again.
        const isNews = model.board !== undefined && board.detailsAt !== model.board.detailsAt
        model = update(model, { board })
        if (isNews) read(true)
        show()
      }))
      dashboard.start().catch(fail)
    }
  } catch (error) { fail(error) }

  try {
    await ended
    await dashboard.stop()
  } catch (error) {
    // Nobody waits for this one: after an error it may never end.
    dashboard.stop().catch(() => {})
    throw error
  } finally { process.off('uncaughtException', fail) }
}
