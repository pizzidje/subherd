// What the list in the side bar shows. Nothing here needs VS Code, so it can be tested alone.
import { DEFAULT_SETTINGS, lastOf, type Board, type Card, type Settings, type Status } from '@subherd/engine/browser'
import type { Shown } from '@subherd/host/protocol'
import { cardText, clean, cut, MOST_LETTERS, STATUS_WORD } from '../../ui/src/card-text.js'

/** All text is plain: it may come from a log. */
export interface Row {
  /** Stays the same while a run lives, so that VS Code keeps the selection and what is open. */
  id: string
  kind: 'project' | 'finished' | 'agent'
  label: string
  description: string
  tooltip: string
  /** One of VS Code's own icons and theme colours. */
  icon: string
  colour?: string
  /** For screen readers. */
  spoken: string
  /** What only the spoken text and the tooltip say, and what they must not say too late. */
  notes?: string
  runId?: string
  children: Row[]
}

const GREY = 'descriptionForeground'
const LOOK: Record<Status, { icon: string; colour: string }> = {
  working: { icon: 'play', colour: 'charts.blue' },
  'long-step': { icon: 'warning', colour: 'list.warningForeground' },
  quiet: { icon: 'debug-pause', colour: GREY },
  ended: { icon: 'dash', colour: GREY },
  failed: { icon: 'error', colour: 'list.errorForeground' },
  stopped: { icon: 'debug-stop', colour: GREY },
  finished: { icon: 'check', colour: 'charts.green' },
}

/** Hebrew, Arabic and the others that are read from right to left. */
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u
/** Keeps the direction of such a text to itself. Others stay as they are, because VS Code finds a row by its first letters. */
const alone = (text: string) => (RIGHT_TO_LEFT.test(text) ? `\u2068${text}\u2069` : text)

function agentRow(card: Card, now: number): Row {
  const { status, progress, facts, overLimit, rounds, planChanged } = card, text = cardText(card, now), { tokens, time, label } = text
  // In a long step the minutes follow the name of the tool.
  const tool = status === 'long-step' && card.openCall ? cut(clean(card.openCall.name)) : text.activity
  const name = alone(text.name), activity = alone(tool) + text.activity.slice(tool.length), notes = text.notes.map((n) => alone(n.text))
  const parts = status === 'long-step' ? [activity] : progress === null ? [activity, ...(facts ? [facts] : [])] : activity.startsWith(`${progress}% `) ? [activity] : [text.progress, activity]
  return {
    id: `run:${card.id}`, kind: 'agent', label: name, description: parts.join(' · '), ...LOOK[status], spoken: label, notes: [overLimit, rounds, planChanged].join(), runId: card.id, children: [],
    tooltip: [name, STATUS_WORD[status] + (progress === null ? '' : `, ${text.progress}${text.step && `, ${text.step.toLowerCase()}`}`), activity, ...notes, `${tokens} tokens, ${time}`].join('\n'),
  }
}

const isShown = (c: Card, { hideBuiltIn }: Settings) => !hideBuiltIn || !c.isBuiltIn

/** Gives a row that has the ID of an earlier one another. Two sessions can have an agent with the same, and then VS Code may show no list at all. */
function apart(rows: Row[], taken = new Set<string>()): Row[] {
  return rows.map((row) => {
    let id = row.id
    for (let n = 2; taken.has(id); n++) id = `${row.id} ${n}`
    taken.add(id)
    return { ...row, id, children: apart(row.children, taken) }
  })
}

/** The rows of the list: agents, and a closed group with the finished ones. Several projects are groups of their own. */
export function rowsOf(board: Board, settings: Settings, now: number): Row[] {
  const projects = board.projects.flatMap(({ path, name, running, finished, finishedCount }): Row[] => {
    const over = finished.filter((c) => isShown(c, settings))
    const children = running.filter((c) => isShown(c, settings)).map((c) => agentRow(c, now))
    if (over.length) {
      const count = finishedCount - (finished.length - over.length), label = `Finished (${count})`
      children.push({ id: `finished:${path}`, kind: 'finished', label, description: '', tooltip: count > over.length ? `${count - over.length} more in History` : '', icon: 'history', spoken: label, children: over.map((c) => agentRow(c, now)) })
    }
    // The end of a long path tells more than its start.
    const spoken = cut(clean(name)), where = clean(path), tooltip = where.length > MOST_LETTERS ? `…${lastOf(where, MOST_LETTERS)}` : where
    return children.length ? [{ id: `project:${path}`, kind: 'project', label: alone(spoken), description: '', tooltip: alone(tooltip), icon: 'repo', spoken, children }] : []
  })
  return apart(projects.length === 1 ? projects[0]!.children : projects)
}

/** Another text when the list must be drawn again. Tokens, running time and the current action change all the time, and are only in the tooltip and the spoken text. */
export const looksOf = (rows: Row[]): string => JSON.stringify(rows, (key, value: unknown) => (key === 'tooltip' || key === 'spoken' ? undefined : value))

export interface List {
  rows: Row[]
  /** For the badge. Zero when the numbers are old. */
  running: number
  /** Shown above the rows. */
  message: string | undefined
  /** Which text of the manifest an empty list shows. */
  empty: '' | 'none' | 'hidden' | 'failed'
}

export const OLD_NUMBERS = 'Reconnecting. These numbers may be out of date.'

/** The problems themselves come from logs, and the dashboard lists them. */
const UNREAD = "Some logs can't be read. Open the dashboard for details."

export function listOf({ connection, board, settings = DEFAULT_SETTINGS }: Shown, now: number): List {
  if (connection === 'failed') return { rows: [], running: 0, message: undefined, empty: 'failed' }
  if (!board) return { rows: [], running: 0, message: 'Reading your logs', empty: '' }
  const rows = rowsOf(board, settings, now)
  if (connection !== 'live') return { rows, running: 0, message: OLD_NUMBERS, empty: '' }
  const running = board.projects.flatMap((p) => p.running).filter((c) => !c.over && isShown(c, settings)).length
  const isUnread = board.problems.length > 0
  // Without rows, every agent that runs is a hidden one. With a log that can't be read, nobody knows whether none runs.
  return { rows, running, message: isUnread ? UNREAD : undefined, empty: rows.length ? '' : board.projects.some((p) => p.running.some((c) => !c.over)) ? 'hidden' : isUnread ? '' : 'none' }
}
