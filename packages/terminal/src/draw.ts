import { formatTokens } from '@subherd/engine/browser'
import { runningText } from '../../ui/src/card-text.js'
import { lookOf, looksFor, poseOf } from '../../ui/src/mascots/looks.js'
import { BLUE, drawCard, drawRow, LINE } from './cards.js'
import { feedbackLines } from './feedback.js'
import { columnsOf, Grid, type Style } from './grid.js'
import { areasOf, CLOSE_OFFER, contentOf, isLeaving, isTooSmall, linesOfDetails, projectsOf, rateable, RATED, ratingOf, ROOM_FOR_RATED, scrollTo, selectedThing, spotsOf, thingsOf, TOP, within, type Areas } from './layout.js'
import { BOLD, DIM, drawLines } from './lines.js'
import { drawMascot } from './mascots.js'
import { selectedItem, type Key, type Model } from './model.js'

const GAP = 2

function headerOf({ board, settings }: Model, width: number): [text: string, style?: Style][] {
  const { running, hidden } = runningText(board, settings)
  const start: [string, Style][] = [[running, BOLD], [hidden, DIM]], parts = [running + hidden]
  if (board) parts.push(`Today at least ${formatTokens(board.today.tokens)} tokens`)
  // A part that doesn't fit is left out whole: a cut number would be a wrong one.
  for (; parts.length > 1; parts.pop()) for (const gap of [3, 2, 1]) if (parts.join(' '.repeat(gap)).length <= width) return [...start, ...parts.slice(1).map((p): [string] => [' '.repeat(gap) + p])]
  return start
}

/** Texts beside each other, with the key that a click on each stands for. */
type Hint = [text: string, key?: Key][]

/** The keys that do something now. */
function hintsOf(model: Model, areas: Areas, withClick: boolean): Hint[] {
  const { place, board, dismissed, openProjects } = model
  const hints: Hint[] = [], add = (text: string, key?: Key) => { hints.push([[text, key]]) }
  if (place === 'details') { if (linesOfDetails(model).lines.length > areas.height) { add('Arrows scroll'); hints.push([['PgUp', 'pageup'], [' '], ['PgDn', 'pagedown'], [' page']]) } }
  else if (spotsOf(model, areas).length > 1) add('Arrows move')

  const what = selectedThing(model, areas)?.what
  if (what) add(`Enter ${what.kind !== 'fold' ? 'details' : openProjects.includes(what.path) ? 'close' : 'open'}${withClick ? ', or click' : ''}`, 'enter')
  if (place === 'cards' && board) add(board.feedback.length ? `f feedback (${board.feedback.length})` : 'f feedback', 'f')
  if (place === 'feedback') {
    const item = selectedItem(model)
    if (item?.evidence.length) add('Enter evidence', 'enter')
    if (item) add('x dismiss', 'x')
    if (dismissed !== undefined) add('z undo', 'z')
  }
  const run = rateable(model, areas)
  if (run) { add(run.rating === 'up' ? 'u take back' : 'u good', 'u'); add(run.rating === 'down' ? 'd take back' : 'd poor', 'd') }
  if (place !== 'cards') add('Esc back', 'escape')
  add('q quit', 'q')
  return hints
}

/** Each hint goes on the first line with room for it, or nowhere. */
function placesOf(hints: Hint[], width: number, most: number): { hint: Hint; x: number; line: number }[] {
  const ends = new Array<number>(most).fill(0)
  return hints.flatMap((hint) => {
    const long = hint.map(([text]) => text).join('').length
    const line = ends.findIndex((end) => !end || end + GAP + long <= width)
    if (line < 0) return []
    const x = ends[line] ? ends[line]! + GAP : 0
    ends[line] = x + long
    return [{ hint, x, line }]
  })
}

function drawHints(g: Grid, y: number, model: Model, areas: Areas, mouse: boolean): void {
  const { place, selected } = model
  const placed = (withClick: boolean) => { const hints = hintsOf(model, areas, withClick), places = placesOf(hints, g.width, areas.keyLines); return { places, areAll: places.length === hints.length } }
  const longer = mouse ? placed(true) : undefined
  // That a click works too is left out when a key would have to go for it.
  for (const { hint, x, line } of (longer?.areAll ? longer : placed(false)).places) {
    let at = x
    for (const [text, key] of hint) {
      const width = g.text(at, y + line, text, DIM)
      if (key) g.mark(at, y + line, width, 1, { kind: 'hint', key, place, selected })
      at += width
    }
  }
}

function drawCards(g: Grid, model: Model, areas: Areas, now: number, beat: number, still: boolean): void {
  // While the user is in the feedback beside them, the cards stay where they were.
  const there: Model = model.place === 'cards' ? model : { ...model, ...(model.back ?? { place: 'cards', selected: undefined, scroll: 0 }) }
  const things = thingsOf(there, areas)
  const scroll = scrollTo(there.scroll, contentOf(there, areas), there.selected, areas.height)
  const projects = projectsOf(model.board, model.settings)
  // Running agents choose their colours first, so a finished one never changes how they look.
  const looks = looksFor([...projects.flatMap((p) => p.running), ...projects.flatMap((p) => p.finished)].map((c) => c.agentType), model.settings.mascots)
  const inRows = things.flatMap(({ what }) => (what.kind === 'row' ? [what.card] : []))
  const longest = Math.max(0, ...inRows.map((c) => columnsOf(c.agentType)))
  // A run that works again keeps its rating.
  const rowWidth = areas.width - (areas.width >= ROOM_FOR_RATED && inRows.some((c) => (c.over && !isLeaving(model, c)) || ratingOf(model, c)) ? RATED : 0)

  for (const { id, x, y: from, width, height, what } of things) {
    const y = TOP + from - scroll
    if (y + height <= TOP || y >= TOP + areas.height) continue
    const selected = model.place === 'cards' && id !== undefined && id === model.selected
    if (id !== undefined) g.mark(x, y, width, height, { kind: 'thing', place: 'cards', id, opens: 'card' in what ? { runId: what.card.id, callIds: [] } : undefined })
    switch (what.kind) {
      case 'card': drawCard(g, x, y, { card: what.card, look: looks.get(what.card.agentType)!, now, beat, selected, still }); break
      case 'row': {
        drawRow(g, x, y, rowWidth, { card: what.card, now, selected, longest })
        const rating = ratingOf(model, what.card)
        if (rating && rowWidth < areas.width) g.text(rowWidth + GAP, y, rating === 'up' ? 'Good' : 'Poor')
        break
      }
      case 'fold':
        if (selected) g.text(0, y, '>', { fg: BLUE, bold: true })
        g.text(GAP, y, what.text, selected ? BOLD : DIM, areas.width - GAP)
        break
      case 'heading': g.text(0, y, what.text, BOLD, areas.width); break
      case 'note': g.text(0, y, what.text, DIM, areas.width); break
      case 'centred': g.text(Math.floor((areas.width - columnsOf(what.text)) / 2), y, what.text, {}, areas.width); break
      case 'mascot': drawMascot(g, x, y, lookOf('general-purpose'), 'quiet', 0)
    }
  }
}

function drawFeedback(g: Grid, model: Model, areas: Areas): void {
  const { x, width } = areas.pane ?? { x: 0, width: areas.width }
  const selected = model.place === 'feedback' ? model.selected : undefined
  const items = model.board?.feedback ?? []
  const { lines, at } = feedbackLines(items, width, selected)
  const scroll = selected === undefined ? 0 : scrollTo(model.scroll, { at, total: lines.length }, selected, areas.height)
  drawLines(g, TOP, lines.slice(scroll, scroll + areas.height), x)
  // The last line of each is empty.
  for (const { id, x: left, y, width: columns, end } of at) g.mark(x + left, TOP + y - scroll, columns, end - 1 - y, { kind: 'thing', place: 'feedback', id, opens: items.find((i) => i.id === id)?.evidence[0] })
}

function drawDetails(g: Grid, model: Model, areas: Areas, now: number, beat: number, still: boolean): void {
  const { details: run, settings, message } = model
  if (!run) { g.text(0, TOP, run === null ? 'This run can no longer be found.' : message ? '' : 'Reading the log'); return }
  const { lines } = linesOfDetails(model, now)
  const scroll = within(model.scroll, lines.length, areas.height)
  const chosen = Object.hasOwn(settings.mascots, run.agentType) ? settings.mascots[run.agentType] : undefined
  const pose = poseOf(run.status)
  drawMascot(g, 0, TOP - scroll, lookOf(run.agentType, chosen), pose, !still && pose === 'working' && beat % 2 ? 1 : 0)
  drawLines(g, TOP, lines.slice(scroll, scroll + areas.height))
}

/** The whole screen, and what a click on it hits. `beat` counts the seconds, for what moves. `mouse` says that clicks work. */
export function draw(model: Model, now: number, beat: number, still: boolean, mouse = false): Grid {
  const { size: { width, height }, place, message } = model
  const g = new Grid(width, height)
  if (isTooSmall(model)) { g.text(0, 0, 'Make this window larger.'); return g }
  const areas = areasOf(model)
  if (place === 'details') drawDetails(g, model, areas, now, beat, still)
  else {
    if (place === 'cards' || areas.pane) drawCards(g, model, areas, now, beat, still)
    if (areas.pane) for (let y = TOP; y < TOP + areas.height; y++) g.text(areas.pane.x - GAP, y, '│', { fg: LINE })
    if (place === 'feedback' || areas.pane) drawFeedback(g, model, areas)
  }

  // Last, over what was scrolled out of its area.
  const bottom = TOP + areas.height
  for (let y = 0; y < height; y++) if (y < TOP || y >= bottom) { g.text(0, y, ' '.repeat(width)); g.mark(0, y, width, 1) }
  let x = 0
  for (const [text, style] of headerOf(model, width)) x += g.text(x, 0, text, style)
  if (message) g.text(0, 1, message, BOLD, areas.width)
  if (areas.pane && place !== 'details') g.text(areas.pane.x, 1, 'Feedback', BOLD)
  areas.offer.forEach((line, i) => {
    const end = g.text(0, bottom + i, line)
    if (line.endsWith(CLOSE_OFFER)) g.mark(end - CLOSE_OFFER.length, bottom + i, CLOSE_OFFER.length, 1, { kind: 'hint', key: 'o', place, selected: model.selected })
  })
  drawHints(g, bottom + areas.offer.length, model, areas, mouse)
  return g
}
