import type { Card, Status } from '@subherd/engine/browser'
import { cardText, progressText, STATUS_WORD } from '../../ui/src/card-text.js'
import { poseOf, type Look } from '../../ui/src/mascots/looks.js'
import type { Grid, Style } from './grid.js'
import { drawMascot, SIZE } from './mascots.js'

export const CARD = { width: 38, height: 8 }

// The status colours are those of theme.css; its line colour would be too faint here. Words keep the colour of the terminal, so they can be read on a light background too.
export const BLUE = '#0A84FF', LINE = '#6C6C70', AMBER = '#FF9F0A'
const GREEN = '#30D158', RED = '#FF453A', GREY = '#8E8E93'
export const COLOUR: Record<Status, string> = { working: BLUE, 'long-step': AMBER, quiet: GREY, ended: GREY, failed: RED, stopped: GREY, finished: GREEN }
/** Beside the word, so that colour is never the only sign. One column wide, except in terminals set to show ambiguous characters wide, where borders and gauges shift too. */
export const SYMBOL: Record<Status, string> = { working: '►', 'long-step': '▲', quiet: '○', ended: '–', failed: '×', stopped: '■', finished: '✓' }

const TEXT_X = 1 + SIZE + 1
const TEXT_WIDTH = CARD.width - TEXT_X - 2
const GAUGE = 17
const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉']

function drawBorder(g: Grid, x: number, y: number, selected: boolean): void {
  const [topLeft, topRight, bottomLeft, bottomRight, across, down] = selected ? '╔╗╚╝═║' : '╭╮╰╯─│'
  const style: Style = selected ? { fg: BLUE, bold: true } : { fg: LINE }
  const right = x + CARD.width - 1, bottom = y + CARD.height - 1
  // Sign by sign, so that a card at the edge of the grid is cut without an ellipsis.
  const put = (atX: number, atY: number, sign: string) => { if (atX < g.width) g.text(atX, atY, sign, style) }
  for (let i = x + 1; i < right; i++) { put(i, y, across!); put(i, bottom, across!) }
  for (let i = y + 1; i < bottom; i++) { put(x, i, down!); put(right, i, down!) }
  put(x, y, topLeft!); put(right, y, topRight!); put(x, bottom, bottomLeft!); put(right, bottom, bottomRight!)
}

/** How many eighths of a column are filled. Only 100% is full. Without a percentage nothing is. */
function litEighths(progress: number | null, columns: number): number {
  const all = columns * 8
  return progress === null || progress <= 0 ? 0 : progress >= 100 ? all : Math.min(all - 1, Math.max(1, Math.round((progress / 100) * all)))
}

function drawGauge(g: Grid, x: number, y: number, card: Card): void {
  const { progress, step } = card, text = progressText(progress, step)
  // As long as the longest text for this many steps leaves it, so that it keeps its length from step to step.
  const columns = progress !== null && step ? TEXT_WIDTH - 1 - `Step ${step.of} of ${step.of}`.length : GAUGE, eighths = litEighths(progress, columns)
  g.text(x, y, '─'.repeat(columns), { fg: LINE })
  g.text(x, y, '█'.repeat(Math.floor(eighths / 8)) + EIGHTHS[eighths % 8]!, { fg: COLOUR[card.status] })
  if (text) g.text(x + columns, y, ` ${text}${progress && step ? `, ${step.number} of ${step.of}` : ''}`)
}

function drawStatus(g: Grid, x: number, y: number, status: Status, max?: number): void {
  g.text(x, y, SYMBOL[status], { fg: COLOUR[status], bold: true }, max)
  g.text(x + 2, y, STATUS_WORD[status], {}, max && max - 2)
}

export function drawCard(g: Grid, x: number, y: number, { card, look, now, beat, selected, still }: { card: Card; look: Look; now: number; beat: number; selected: boolean; still: boolean }): void {
  const { name, activity, notes, tokens, time } = cardText(card, now, true)
  drawBorder(g, x, y, selected)
  drawMascot(g, x + 1, y + 1, look, poseOf(card.status), !still && beat % 2 ? 1 : 0)

  const left = x + TEXT_X
  const [note] = notes
  g.text(left, y + 1, name, { bold: true }, TEXT_WIDTH)
  g.text(left, y + 2, activity, {}, TEXT_WIDTH)
  if (note) g.text(left, y + 3, note.text, note.warning ? { bold: true } : { dim: true }, TEXT_WIDTH)
  drawGauge(g, left, y + 4, card)
  drawStatus(g, left, y + 5, card.status)
  g.text(left, y + 6, `${tokens}  ${time}`, { dim: true }, TEXT_WIDTH)
}

/** The widest each part of a row gets. */
const COLUMN = { marker: 2, status: 11, percent: 4, tokens: 6, time: 7 }
const GAP = 2
/** What a very long name leaves to the activity. */
const LEAST_ACTIVITY = 12

/** A card in one line, for when they don't all fit. A narrow row leaves out the activity first, then the tokens. `longest` is the number of columns of the longest name in the list. */
export function drawRow(g: Grid, x: number, y: number, width: number, { card, now, selected, longest }: { card: Card; now: number; selected: boolean; longest: number }): void {
  const { name, activity, progress, tokens, time } = cardText(card, now)
  const withTokens = width >= 52, withActivity = width >= 70
  const others = COLUMN.marker + COLUMN.status + COLUMN.percent + COLUMN.time + 3 * GAP + (withTokens ? COLUMN.tokens + GAP : 0) + (withActivity ? GAP : 0)
  const free = Math.max(0, width - others)
  const nameWidth = withActivity ? Math.min(longest, free - LEAST_ACTIVITY) : free

  const end = x + width
  let at = x
  const room = (most: number) => Math.max(0, Math.min(most, end - at))
  const put = (text: string, columns: number, style: Style, right = false) => {
    g.text(right ? at + Math.max(0, columns - text.length) : at, y, text, style, room(columns))
    at += columns + GAP
  }
  g.text(at, y, selected ? '>' : ' ', { fg: BLUE, bold: true }, room(1))
  at += COLUMN.marker
  put(name, nameWidth, { bold: true })
  drawStatus(g, at, y, card.status, room(COLUMN.status))
  at += COLUMN.status + GAP
  // The words for a first step only fit beside the activity.
  const inWords = withActivity && !progress.endsWith('%') ? progress : ''
  put(card.progress === null || inWords ? '' : `${card.progress}%`, COLUMN.percent, {}, true)
  if (withActivity) put(inWords ? `${inWords}: ${activity}` : activity, free - nameWidth, {})
  if (withTokens) put(tokens, COLUMN.tokens, { dim: true }, true)
  put(time, COLUMN.time, { dim: true }, true)
}
