import { APP_ID, isOver, type Board, type Card, type Rating, type Settings } from '@subherd/engine/browser'
import { CARD } from './cards.js'
import { detailsLines } from './details.js'
import { feedbackLines, type Spot } from './feedback.js'
import { wrap } from './grid.js'
import { SIZE } from './mascots.js'
import type { Model } from './model.js'

/** With less than this, only a request for more is shown. */
const LEAST = { width: 40, height: 12 }
/** The header, and below it a line for messages. */
export const TOP = 2
/** Below this the keys need two lines. */
const KEYS_IN_ONE = 80
const PANE = { least: 40, most: 60, gap: 3 }
/** Room for "Good" or "Poor" at the end of a row, when there is enough. */
export const RATED = 6
export const ROOM_FOR_RATED = 60
const CELL = CARD.width + 1
const OFFER = 'For real percentages, about 250 more tokens per call to Claude:'
export const CLOSE_OFFER = 'o hides this'

/** What something on the main screen is, and what it needs to be drawn. */
type What =
  | { kind: 'card' | 'row'; card: Card }
  | { kind: 'fold'; text: string; path: string }
  | { kind: 'heading' | 'note' | 'centred'; text: string }
  | { kind: 'mascot' }
export type Thing = Omit<Spot, 'id'> & { id?: string; height: number; what: What }

export const isTooSmall = ({ size }: Model): boolean => size.width < LEAST.width || size.height < LEAST.height

/** The projects without what the user hides. */
export function projectsOf(board: Board | undefined, { hideBuiltIn }: Settings): Board['projects'] {
  const projects = board?.projects ?? []
  if (!hideBuiltIn) return projects
  return projects.map((p) => {
    const finished = p.finished.filter((c) => !c.isBuiltIn)
    return { ...p, running: p.running.filter((c) => !c.isBuiltIn), finished, finishedCount: p.finishedCount - (p.finished.length - finished.length) }
  }).filter((p) => p.running.length || p.finished.length)
}

export interface Areas {
  /** How many lines there are between the header and the keys. */
  height: number
  /** Columns for the cards, and how many of them fit beside each other. */
  width: number; columns: number
  /** The feedback beside the cards, in a wide window. */
  pane?: { x: number; width: number }
  offer: string[]; keyLines: number
}

export function areasOf(model: Model): Areas {
  const { size, place, board, settings } = model
  const beside = Math.floor((size.width - PANE.least - PANE.gap + 1) / CELL)
  const isWide = beside >= 2
  const columns = isWide ? beside : Math.max(1, Math.floor((size.width + 1) / CELL))
  const paneWidth = Math.min(PANE.most, size.width - columns * CELL + 1 - PANE.gap)
  const showsCards = place === 'cards' || (place === 'feedback' && isWide)
  const offer = showsCards && board && board.offersAddon && !settings.addonOfferClosed ? wrap(`${OFFER} ${model.command ?? APP_ID} addon`, size.width) : []
  if (offer.length) {
    // A command over two lines could not be marked and typed, so it then gets a line of its own.
    const command = `${model.command ?? APP_ID} addon`
    if (!offer.at(-1)!.endsWith(command)) offer.splice(0, offer.length, ...wrap(OFFER, size.width), command)
    const last = offer.at(-1)!
    if (last.length + 2 + CLOSE_OFFER.length <= size.width) offer[offer.length - 1] = `${last}  ${CLOSE_OFFER}`
    else offer.push(CLOSE_OFFER)
  }
  const keyLines = size.width < KEYS_IN_ONE ? 2 : 1
  return {
    height: Math.max(1, size.height - TOP - offer.length - keyLines), columns, offer, keyLines,
    width: isWide ? size.width - paneWidth - PANE.gap : size.width, ...(isWide ? { pane: { x: size.width - paneWidth, width: paneWidth } } : {}),
  }
}

const FOLD = 'finished:'

/** Everything on the main screen from top to bottom, however long it gets. */
function thingsAs(kind: 'card' | 'row', { board, settings, openProjects }: Model, { width, columns }: Areas): Thing[] {
  const things: Thing[] = []
  let y = 0, top = 0
  const put = (what: What, height = 1, x = 0, columnsTaken = width, id?: string) => { things.push({ id, x, y, width: columnsTaken, height, top: id === undefined ? y : top, end: y + height, what }) }
  /** What can be selected takes the headings above it along. */
  const next = (height = 1) => { y += height; top = y }
  if (!board) { put({ kind: 'note', text: 'Reading your logs' }); return things }

  for (const text of board.problems) { put({ kind: 'note', text }); y++ }
  const projects = projectsOf(board, settings)
  if (!projects.some((p) => p.running.length)) {
    put({ kind: 'mascot' }, SIZE / 2, Math.floor((width - SIZE) / 2), SIZE)
    y += SIZE / 2 + 1
    const isHidden = board.projects.some((p) => p.running.some((c) => !c.over))
    for (const text of wrap(isHidden ? 'Only hidden built-in agents are running.' : 'No subagents running. Start one in Claude Code and it appears here.', width)) { put({ kind: 'centred', text }); y++ }
    y++
  }
  projects.forEach(({ path, name, running, finished, finishedCount }, n) => {
    if (n > 0 && kind === 'row') y++
    put({ kind: 'heading', text: name })
    y++
    if (kind === 'row') for (const card of running) { put({ kind, card }, 1, 0, width, card.id); next() }
    else {
      for (let i = 0; i < running.length; i += columns) {
        running.slice(i, i + columns).forEach((card, column) => put({ kind, card }, CARD.height, column * CELL, CARD.width, card.id))
        next(CARD.height)
      }
    }
    if (!finishedCount) return
    const open = openProjects.includes(path)
    put({ kind: 'fold', path, text: `Finished (${finishedCount})` }, 1, 0, width, FOLD + path)
    next()
    if (!open) return
    for (const card of finished) { put({ kind: 'row', card }, 1, 0, width, card.id); next() }
    if (finishedCount > finished.length) { put({ kind: 'note', text: `  ${finishedCount - finished.length} more in the desktop app or VS Code` }); y++ }
  })
  // The last one that can be selected takes along what follows it.
  const last = things.findLast((t) => t.id !== undefined)
  if (last) for (const t of things) if (t.y === last.y) t.end = y
  return things
}

const heightOf = (things: Thing[]) => Math.max(0, ...things.map((t) => t.y + t.height))

/** Cards, or rows when the cards don't all fit. An opened list of finished runs doesn't count, or opening it would change everything above it. */
export function thingsOf(model: Model, areas: Areas): Thing[] {
  const fits = heightOf(thingsAs('card', { ...model, openProjects: [] }, areas)) <= areas.height
  return thingsAs(fits ? 'card' : 'row', model, areas)
}

/** What can be selected in a place, in order, and how many lines everything there takes. */
export interface Content { at: Spot[]; total: number }

export function contentOf(model: Model, areas: Areas): Content {
  if (model.place === 'cards') {
    const things = thingsOf(model, areas)
    return { at: things.filter((t): t is Thing & { id: string } => t.id !== undefined), total: heightOf(things) }
  }
  if (model.place !== 'feedback') return { at: [], total: 0 }
  const { lines, at } = feedbackLines(model.board?.feedback ?? [], areas.pane?.width ?? areas.width)
  return { at, total: lines.length }
}
export const spotsOf = (model: Model, areas: Areas): Spot[] => contentOf(model, areas).at

/** A first line that leaves no empty space below while something is hidden above. */
export const within = (scroll: number, total: number, height: number): number => Math.max(0, Math.min(scroll, total - height))

/** The first line to show, so that the selection is in view. */
export function scrollTo(scroll: number, { at, total }: Content, selected: string | undefined, height: number): number {
  const spot = at.find((s) => s.id === selected)
  if (!spot) return 0
  let first = Math.max(within(scroll, total, height), spot.end - height)
  const top = spot.end - spot.top <= height ? spot.top : spot.y
  if (top < first) first = top
  return first
}

/** The rating of a run, or the one that is being saved. */
export function ratingOf({ saving }: Model, { id, rating }: { id: string; rating?: Rating | null }): Rating | null {
  const saved = rating ?? null, next = saving?.get(id)
  return next === undefined ? saved : next
}

export const linesOfDetails = (model: Model, now = 0) => (model.details ? detailsLines(model.details, model.size.width, now, ratingOf(model, model.details), model.find) : { lines: [] })

/** Whether it has finished a moment ago and still stands among the running ones. */
export const isLeaving = ({ board }: Model, { id, over }: Card): boolean => over && (board?.projects.some((p) => p.running.some((c) => c.id === id)) ?? false)

/** The run that can be rated now, with its rating. Only finished runs can. */
export function rateable(model: Model, areas: Areas): { runId: string; rating: Rating | null } | undefined {
  const { place, details } = model
  if (place === 'details') return details && isOver(details.status) ? { runId: details.id, rating: ratingOf(model, details) } : undefined
  const card = cardAt(model, areas)
  return card?.over && !isLeaving(model, card) ? { runId: card.id, rating: ratingOf(model, card) } : undefined
}

export function selectedThing(model: Model, areas: Areas): Thing | undefined {
  return model.place === 'cards' ? thingsOf(model, areas).find((t) => t.id !== undefined && t.id === model.selected) : undefined
}
function cardAt(model: Model, areas: Areas): Card | undefined {
  const what = selectedThing(model, areas)?.what
  return what?.kind === 'card' || what?.kind === 'row' ? what.card : undefined
}
