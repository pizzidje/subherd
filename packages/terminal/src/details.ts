import { AGENT_WROTE, CHECK_IT, formatCount, formatDuration, isOver, stepOf, type Rating, type RoundDetails, type RunDetails, type Status, type WorkItem } from '@subherd/engine/browser'
import { isBusy, progressText, STATUS_WORD, techOf } from '../../ui/src/card-text.js'
import { AMBER, COLOUR, SYMBOL } from './cards.js'
import { columnsOf, type Style } from './grid.js'
import { BOLD, DIM, MARK, paragraph, type Line, type Span } from './lines.js'
import { SIZE } from './mascots.js'

const MOST_LETTERS = 5_000
const MOST_OF_REQUEST = 400
/** Longer lines are hard to read. */
const WIDEST = 100
const GAP = 2
/** How much of the step that the agent is on stands under it. The rest is in the work. */
const LATEST = 5
const NOTE: Style = { fg: AMBER }
const NOTHING: string[] = []

// One formatter for all times, because making one takes long.
const times = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' })
const clock = (at: number) => times.format(at)
const CLOCK = columnsOf(clock(0))

const statusOf = (x: number, status: Status): Span[] => [[x, SYMBOL[status], { fg: COLOUR[status], bold: true }], [x + 2, STATUS_WORD[status]]]

/** Texts beside each other. */
function beside(x: number, texts: string[], style?: Line[number][2]): Span[] {
  return texts.map((text) => { const span: Span = [x, text, style]; x += columnsOf(text) + GAP; return span })
}

/** Names with a value behind each, one below the other. */
function table(rows: [name: string, value: string][], width: number): Line[] {
  const widest = Math.min(Math.floor(width / 2), Math.max(...rows.map(([name]) => columnsOf(name))))
  return rows.map(([name, value]) => [[GAP, name, undefined, widest], [GAP + widest + GAP, value]])
}

const percentOf = (round: RoundDetails) => progressText(round.progress, stepOf(round.checklist, round.status))

function factsOf(round: RoundDetails, now: number): string[] {
  const time = (isOver(round.status) ? round.endedAt : Math.max(now, round.endedAt)) - round.startedAt
  return [formatDuration(time), `${round.toolCalls} tool call${round.toolCalls === 1 ? '' : 's'}`]
}

/** Six lines beside the mascot. */
function headOf(run: RunDetails, width: number, now: number, rating: Rating | null): Line[] {
  const x = SIZE + GAP, round = run.rounds.at(-1)
  const status = round?.status ?? run.status
  return [
    [],
    [[x, run.agentType, BOLD, width - x]],
    [[x, run.title, undefined, width - x]],
    [...statusOf(x, status), ...(round && round.progress !== null ? [[x + 2 + columnsOf(STATUS_WORD[status]) + GAP, percentOf(round), BOLD] as Span] : [])],
    round ? beside(x, [...factsOf(round, now), ...(run.model ? [run.model] : [])], DIM) : [],
    isOver(run.status) && rating ? [[x, rating === 'up' ? 'Rated good' : 'Rated poor']] : [],
  ]
}

const tookOf = (w: WorkItem, over: boolean): string => (w.kind === 'said' ? '' : w.kind === 'note' ? '  note' : `  ${w.failed ? 'failed, ' : ''}${w.endedAt !== undefined ? formatDuration(w.endedAt - w.at) : over ? 'no answer' : 'now'}`)

/** What the agent does in the step that it is on, in the order it happens, and with what. */
function walkOf(round: RoundDetails, step: number, x: number, width: number): Line[] {
  const work = round.work.filter((w) => w.step === step)
  const lines = work.slice(-LATEST).flatMap((w) => [...paragraph(x, width, w.text + tookOf(w, false), w.kind === 'note' ? NOTE : undefined), ...(w.kind === 'did' ? paragraph(x + GAP, width, techOf(w), DIM) : [])])
  if (round.status === 'working' && !isBusy(work)) lines.push([[x, work.length ? 'Working out what to do next' : 'Starting this step', DIM]])
  return lines
}

function workOf(round: RoundDetails, width: number, find: string[]): { lines: Line[]; found?: number } {
  if (!round.work.length) return { lines: [[[GAP, 'Nothing yet.', DIM]]] }
  const over = isOver(round.status), x = GAP + CLOCK + GAP
  const lines: Line[] = []
  let found: number | undefined
  for (const w of round.work.toReversed()) {
    const marked = w.kind === 'did' && find.includes(w.callId)
    if (marked) found ??= lines.length
    const [first, ...rest] = paragraph(x, width, w.text + tookOf(w, over), marked ? BOLD : w.kind === 'did' ? DIM : w.kind === 'note' ? NOTE : undefined)
    lines.push([...(marked ? [MARK] : []), [GAP, clock(w.at), DIM], ...first!], ...rest)
  }
  if (round.earlier > 0) lines.push([], ...paragraph(GAP, width, `${round.earlier.toLocaleString('en')} earlier entries are not shown`, DIM))
  return { lines, found }
}

/** Everything that stays the same until the run is read again. */
function bodyOf(run: RunDetails, width: number, find: string[]): { lines: Line[]; found?: number } {
  const lines: Line[] = []
  let found: number | undefined
  const part = (title: string, content: Line[]) => { lines.push([[0, title, BOLD]], ...content, []) }
  const text = (t: string, style?: Line[number][2]) => paragraph(GAP, width, t, style)

  if (!run.fromLog) lines.push(...paragraph(0, width, 'Claude Code has removed this log. These are the saved numbers.'), [])
  run.rounds.toReversed().forEach((round, i) => {
    const { checklist: list, request, result, errors, tools, files, status } = round
    if (run.rounds.length > 1) {
      const title = `Round ${round.index + 1}`, x = title.length + GAP
      // The newest one has these facts at the top.
      const facts = i === 0 ? [] : [...statusOf(x, status), ...beside(x + 2 + STATUS_WORD[status].length + GAP, [...(round.progress === null ? [] : [percentOf(round)]), ...factsOf(round, round.endedAt)], DIM)]
      lines.push([[0, title, BOLD], ...facts], [])
    }
    if (!isOver(status) && list?.current) lines.push(...paragraph(0, width, `Step ${list.current} of ${list.steps.length}: ${list.steps[list.current - 1]}`), [])
    if (list) {
      part('Steps', list.steps.flatMap((step, n) => {
        const word = status === 'finished' || n + 1 < list.current ? 'done' : n + 1 === list.current ? 'now' : 'to do'
        const [first, ...rest] = paragraph(GAP + 7, width, step, word === 'now' ? BOLD : undefined)
        return [[[GAP, word, word === 'now' ? BOLD : DIM], ...first!], ...rest, ...(word === 'now' && run.fromLog && !isOver(status) ? walkOf(round, n + 1, GAP + 7 + GAP, width) : [])] as Line[]
      }))
    }
    if (request) part('Task', text(request.length > MOST_OF_REQUEST ? `${request.slice(0, MOST_OF_REQUEST)}…` : request))
    if (result) part('Result', [...text(result.slice(0, MOST_LETTERS)), ...(result.length > MOST_LETTERS ? [[], ...text('The rest is in the desktop app or VS Code.', DIM)] : [])])
    if (i === 0) {
      const { tokens: t, nested, lesson } = run
      if (lesson) part('What would have helped', [...text(`${AGENT_WROTE} ${lesson}`), ...text(CHECK_IT, DIM)])
      part('Tokens, whole run', [
        ...table([['Input', formatCount(t.input)], ['Output', formatCount(t.output)], ['Cache read', formatCount(t.cacheRead)], ['Cache write', formatCount(t.cacheWrite5m + t.cacheWrite1h)]], width),
        ...text('At least: Claude Code does not log every request.', DIM),
      ])
      if (nested.length) part('Agents it started', nested.flatMap((n) => [[[GAP, n.agentType, BOLD, width - GAP - 13], ...statusOf(width - 11, n.status)], ...(n.title ? [[[GAP, n.title, DIM, width - GAP]] as Line] : [])]))
    }
    if (errors.length) part('Errors', errors.flatMap((e) => { const [first, ...rest] = paragraph(GAP + CLOCK + GAP, width, e.text); return [[[GAP, clock(e.at), DIM], ...first!], ...rest] as Line[] }))
    if (tools.length) part('Tools', table(tools.map((t) => [t.name, `${t.count}${t.failed ? `, ${t.failed} failed` : ''}`]), width))
    if (files.length) part('Files changed', files.flatMap((f) => text(f)))
    if (run.fromLog) {
      const work = workOf(round, width, find)
      if (work.found !== undefined) found ??= lines.length + 1 + work.found
      part('Work', work.lines)
    }
  })
  return { lines, found }
}

/** Drawing happens far more often than reading. */
const bodies = new WeakMap<RunDetails, { width: number; find: string[]; body: ReturnType<typeof bodyOf> }>()

/** One run in full, the newest round first. `found` is the first line about one of the calls to point out. */
export function detailsLines(run: RunDetails, room: number, now: number, rating = run.rating ?? null, find = NOTHING): { lines: Line[]; found?: number } {
  const width = Math.min(room, WIDEST)
  let known = bodies.get(run)
  if (known?.width !== width || known.find !== find) bodies.set(run, known = { width, find, body: bodyOf(run, width, find) })
  const head = [...headOf(run, width, now, rating), []]
  const { lines, found } = known.body
  return { lines: [...head, ...lines], found: found === undefined ? undefined : head.length + found }
}
