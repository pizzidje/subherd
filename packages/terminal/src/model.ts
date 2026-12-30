import { AGENT_WROTE, DEFAULT_SETTINGS, type Board, type FeedbackItem, type Rating, type RunDetails, type Settings } from '@subherd/engine/browser'
import type { Spot } from './feedback.js'
import { areasOf, contentOf, isTooSmall, linesOfDetails, rateable, scrollTo, selectedThing, spotsOf, within, type Areas } from './layout.js'

export type Key = 'up' | 'down' | 'left' | 'right' | 'home' | 'end' | 'pageup' | 'pagedown' | 'enter' | 'escape' | 'f' | 'u' | 'd' | 'x' | 'z' | 'o' | 'q'
type Place = 'cards' | 'feedback' | 'details'
/** What stands somewhere on the screen: the key of a hint and what it was about, or something to choose and the run that Enter opens there. */
export type Target =
  | { kind: 'hint'; key: Key; place: Place; selected?: string }
  | { kind: 'thing'; place: 'cards' | 'feedback'; id: string; opens?: { runId: string; callIds: string[] } }

/** Where the user is: what is selected there, and the first line in view. In the details the selection is the run they are about. */
export interface Where { place: Place; selected?: string; scroll: number; /** Where Escape goes. */ back?: Where }
export interface Model extends Where {
  board?: Board; settings: Settings; size: { width: number; height: number }
  /** Undefined until they are read, and null when there are none. */
  details?: RunDetails | null
  /** Calls to point out in the details. */
  find?: string[]
  /** Projects whose finished runs are shown. */
  openProjects: string[]
  /** Ratings on their way to the disk, by run. They count as given, so that the same key takes them back. */
  saving?: ReadonlyMap<string, Rating | null>
  /** The feedback item that was dismissed last, which can still be undone. */
  dismissed?: string
  /** Stays until the next key. */
  message?: string
  /** What the user types to run the app, when that isn't its name. */
  command?: string
}
export type Action =
  | { do: 'details'; runId: string; find: string[] }
  | { do: 'rate'; runId: string; rating: Rating | null }
  | { do: 'dismiss'; itemId: string; dismissed: boolean }
  | { do: 'close-offer' }
  | { do: 'quit' }
interface Result { model: Model; action?: Action }

const START: Where = { place: 'cards', selected: undefined, scroll: 0, back: undefined }

export const startModel = (size: Model['size'], command?: string): Model => ({ ...START, settings: DEFAULT_SETTINGS, size, openProjects: [], command })

/** The nearest that is still there, in the order they had before. */
function nearest(before: string[], after: string[], selected: string | undefined): string | undefined {
  if (selected !== undefined && after.includes(selected)) return selected
  const at = selected === undefined ? -1 : before.indexOf(selected)
  if (at < 0) return after[0]
  for (let far = 1; far < before.length; far++) for (const id of [before[at + far], before[at - far]]) if (id !== undefined && after.includes(id)) return id
  return after[Math.min(at, after.length - 1)]
}

/** The first line in view moves only as far as the selection and the length of the list need. */
function inView(model: Model): Model {
  if (model.place === 'details') return model
  const areas = areasOf(model)
  return { ...model, scroll: scrollTo(model.scroll, contentOf(model, areas), model.selected, areas.height) }
}

/** The model with something new from outside. The selection stays where it was, or goes to the nearest. */
export function update(model: Model, news: Partial<Pick<Model, 'board' | 'settings' | 'size'>>): Model {
  const next = { ...model, ...news }
  const follow = (where: Where): Where => {
    const back = where.back && follow(where.back)
    if (where.place === 'details') return { ...where, back }
    const [before, after] = [model, next].map((m) => { const there = { ...m, ...where }; return spotsOf(there, areasOf(there)).map((s) => s.id) })
    const { selected, scroll } = inView({ ...next, ...where, selected: nearest(before!, after!, where.selected) })
    return { place: where.place, selected, scroll, back }
  }
  const { place, selected, scroll, back } = model
  return { ...next, ...follow({ place, selected, scroll, back }) }
}

/** Where the lines from `top` on stand now. New work comes in above and below them, and the line at the top can be gone or changed, so it looks for the first one that is still there. */
function placeOf(old: string[], now: string[], top: number, height: number): number {
  for (let skip = 0; skip < height && top + skip < old.length; skip++) {
    if (old[top + skip] === '[]') continue
    let best = -1, most = 0
    now.forEach((line, i) => {
      if (line !== old[top + skip]) return
      let same = 1
      while (same < height && old[top + skip + same] !== undefined && old[top + skip + same] === now[i + same]) same++
      // Two that are equally alike: the nearer one.
      if (same > most || (same === most && Math.abs(i - skip - top) < Math.abs(best - skip - top))) { best = i; most = same }
    })
    if (most) return Math.max(0, best - skip)
  }
  return top
}

/** The model with details that were just read. New ones start at the call to point out; later ones stay at the lines being read. */
export function withDetails(model: Model, details: RunDetails | null): Model {
  const next = { ...model, details }
  const { height } = areasOf(next), { lines, found } = linesOfDetails(next)
  if (!model.details) return found === undefined ? next : { ...next, scroll: within(found - Math.floor(height / 2), lines.length, height) }
  const old = linesOfDetails(model).lines, scroll = within(model.scroll, old.length, height)
  return { ...next, scroll: within(scroll && placeOf(old.map((l) => JSON.stringify(l)), lines.map((l) => JSON.stringify(l)), scroll, height), lines.length, height) }
}

/** Where a key that moves leads to, or nowhere at the edges. */
function moved(spots: Spot[], here: Spot, key: Key, page: number): Spot | undefined {
  const nearestTo = (all: Spot[], y: number) => {
    const row = Math.min(...all.map((s) => Math.abs(s.y - y)))
    return all.filter((s) => Math.abs(s.y - y) === row).sort((a, b) => Math.abs(a.x - here.x) - Math.abs(b.x - here.x))[0]
  }
  const above = spots.filter((s) => s.y < here.y), below = spots.filter((s) => s.y > here.y), row = spots.filter((s) => s.y === here.y)
  switch (key) {
    case 'up': return nearestTo(above, here.y)
    case 'down': return nearestTo(below, here.y)
    case 'left': return row[row.indexOf(here) - 1]
    case 'right': return row[row.indexOf(here) + 1]
    case 'home': return spots[0]
    case 'end': return spots.at(-1)
    case 'pageup': return nearestTo(above, here.y - page)
    case 'pagedown': return nearestTo(below, here.y + page)
    default: return undefined
  }
}

function scrolled(model: Model, key: Key, { height }: Areas): number {
  const total = linesOfDetails(model).lines.length
  const by: Partial<Record<Key, number>> = { up: -1, down: 1, pageup: 1 - height, pagedown: height - 1, home: -Infinity, end: Infinity }
  return within(within(model.scroll, total, height) + (by[key] ?? 0), total, height)
}

const MOVES: Key[] = ['up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown']

/** The details of a run. Escape goes back to where the user is now. */
function open(model: Model, runId: string, find: string[]): Result {
  const { place, selected, scroll, back } = model
  return { model: { ...model, place: 'details', selected: runId, scroll: 0, back: { place, selected, scroll, back }, details: undefined, find }, action: { do: 'details', runId, find } }
}

/** What a key changes, and what the app has to do for it. */
export function press(before: Model, key: Key): Result {
  if (key === 'q') return { model: before, action: { do: 'quit' } }
  if (isTooSmall(before)) return { model: before }
  const { message, ...rest } = before
  const model: Model = message === undefined ? before : rest
  const { place, selected, scroll, back, board } = model
  const areas = areasOf(model)
  const here: Where = { place, selected, scroll, back }
  const leave = (): Model => inView({ ...model, ...START, ...back, details: undefined, find: undefined })

  if (MOVES.includes(key)) {
    if (place === 'details') return { model: { ...model, scroll: scrolled(model, key, areas) } }
    const spots = spotsOf(model, areas), at = spots.find((s) => s.id === selected)
    const to = at && moved(spots, at, key, areas.height)
    return { model: to ? inView({ ...model, selected: to.id }) : model }
  }
  if (key === 'escape') return { model: place === 'cards' ? model : leave() }
  if (key === 'o') return areas.offer.length ? { model, action: { do: 'close-offer' } } : { model }
  if (key === 'u' || key === 'd') {
    const run = rateable(model, areas), chosen = key === 'u' ? 'up' : 'down'
    if (!run) return { model }
    const rating = run.rating === chosen ? null : chosen
    return { model: { ...model, saving: new Map(model.saving).set(run.runId, rating) }, action: { do: 'rate', runId: run.runId, rating } }
  }

  if (place === 'cards') {
    if (key === 'f' && board) return { model: update({ ...model, place: 'feedback', selected: undefined, scroll: 0, back: here }, {}) }
    const what = key === 'enter' ? selectedThing(model, areas)?.what : undefined
    if (what?.kind === 'card' || what?.kind === 'row') return open(model, what.card.id, [])
    if (what?.kind === 'fold') {
      const { openProjects } = model
      return { model: inView({ ...model, openProjects: openProjects.includes(what.path) ? openProjects.filter((p) => p !== what.path) : [...openProjects, what.path] }) }
    }
  }
  if (place === 'feedback') {
    const item = selectedItem(model)
    if (key === 'f') return { model: leave() }
    if (key === 'enter' && item?.evidence[0]) return open(model, item.evidence[0].runId, item.evidence[0].callIds)
    if (key === 'x' && item) return { model: { ...model, dismissed: item.id, message: `${item.fromAgent ? `Dismissed. ${AGENT_WROTE}` : 'Dismissed:'} ${item.what}` }, action: { do: 'dismiss', itemId: item.id, dismissed: true } }
    if (key === 'z' && model.dismissed !== undefined) return { model: { ...model, dismissed: undefined }, action: { do: 'dismiss', itemId: model.dismissed, dismissed: false } }
  }
  return { model }
}

/**
 * What a click changes: on a hint the same as its key, on anything else the same as choosing it and pressing Enter.
 * The target is what was on the screen, so the model can already be further.
 */
export function click(before: Model, target: Target): Result {
  if (target.kind === 'hint') {
    const isSame = target.place === before.place && target.selected === before.selected
    return isSame || target.key === 'q' ? press(before, target.key) : { model: before }
  }
  if (isTooSmall(before)) return { model: before }
  let model: Model = { ...before, message: undefined }
  while (model.place !== target.place && model.back) model = press(model, 'escape').model
  if (model.place !== target.place) model = press(model, 'f').model
  const isThere = spotsOf(model, areasOf(model)).some((s) => s.id === target.id)
  if (isThere) model = inView({ ...model, selected: target.id })
  // A run that left the board can still be opened.
  if (target.opens) return open(model, target.opens.runId, target.opens.callIds)
  return isThere ? press(model, 'enter') : { model: before }
}

export const selectedItem = ({ place, board, selected }: Model): FeedbackItem | undefined => (place === 'feedback' ? board?.feedback.find((i) => i.id === selected) : undefined)
