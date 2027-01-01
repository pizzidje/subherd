import { firstOf, formatCount, formatDuration, formatTokens, STATUS_WORD, type Board, type Card, type Settings, type StepOf, type WorkItem } from '@subherd/engine/browser'

// The VS Code list and the terminal app use these words too, so nothing here may need a page.

export { STATUS_WORD }

export const MOST_LETTERS = 100
export const cut = (text: string) => (text.length > MOST_LETTERS ? `${firstOf(text, MOST_LETTERS)}…` : text)

/** What a terminal takes for a command. A page doesn't obey it, but would show the rest of it, such as "[31m". */
const COMMANDS = /(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|(?:\x1b[\]PX^_]|[\x90\x98\x9d-\x9f])[^\x07\x1b\x80-\x9f]*(?:\x07|\x1b\\|\x9c)|\x1b[ -/]*[0-~]/g
/** On one line, and without commands and the signs that turn text around: with those, a name from a log could change how the text beside it reads. */
export const clean = (text: string) => text.replace(COMMANDS, '').replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim()

function minutes(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

/** What the header says about running agents. It counts the shown ones, like the badge in VS Code, and `hidden` stands behind that in a quieter colour. */
export function runningText(board: Board | undefined, { hideBuiltIn }: Pick<Settings, 'hideBuiltIn'>): { running: string; hidden: string } {
  const running = board?.projects.flatMap((p) => p.running).filter((c) => !c.over) ?? []
  const hidden = hideBuiltIn ? running.filter((c) => c.isBuiltIn).length : 0
  return { running: `Running ${running.length - hidden}`, hidden: hidden ? `, ${hidden} hidden` : '' }
}

/** What stands where the percentage is. A first step can take most of the time, so it says which step that is: 0% would look as if nothing happened. */
export const progressText = (progress: number | null, step: StepOf | null): string => (progress === null ? '' : progress === 0 && step ? `Step ${step.number} of ${step.of}` : `${progress}%`)

export interface CardText {
  name: string
  activity: string
  notes: { text: string; warning?: true }[]
  /** As `progressText` says it. */
  progress: string
  /** The step, unless `progress` says it already. */
  step: string
  tokens: string
  time: string
  /** All of it in one sentence, for screen readers. */
  label: string
}

/** What a card says about an agent, in words. `narrow` is for places with room for only 22 letters. */
export function cardText(card: Card, now: number, narrow = false): CardText {
  const { status, openCall, rounds, planChanged, overLimit, stoppedAtLimit } = card
  const name = cut(clean(card.agentType)) || 'unknown agent'
  const long = status === 'long-step' && openCall
  const activity = long ? `${cut(clean(openCall.name))}, ${minutes(now - openCall.startedAt)}` : cut(clean(card.activity))
  const doing = long ? '' : card.facts ?? cut(clean(card.action ?? ''))
  const notes: CardText['notes'] = [
    ...(long ? [{ text: narrow ? 'maybe waiting or stuck' : 'may be waiting for you or stuck' }] : []),
    ...(stoppedAtLimit ? [{ text: 'Stopped at your limit', warning: true as const }] : overLimit !== null ? [{ text: `Over your ${formatCount(overLimit)} limit`, warning: true as const }] : []),
    ...(rounds > 1 ? [{ text: `Round ${rounds}` }] : []),
    ...(planChanged ? [{ text: 'Plan changed' }] : []),
    ...(doing ? [{ text: doing }] : []),
  ]
  const progress = progressText(card.progress, card.step), step = card.progress && card.step ? `Step ${card.step.number} of ${card.step.of}` : ''
  const tokens = formatTokens(card.roundTokens)
  const time = formatDuration((card.endedAt ?? now) - card.startedAt)
  const label = [name, STATUS_WORD[status].toLowerCase(), progress ? progress.replace('%', ' percent').toLowerCase() : 'no percentage', ...(step ? [step.toLowerCase()] : []), activity, ...notes.map((n) => n.text), `${tokens} tokens`, time].join(', ')
  return { name, activity, notes, progress, step, tokens, time, label }
}

/** Whether one of the calls still runs. Several can run at once, and the newest may end first. */
export const isBusy = (work: WorkItem[]): boolean => work.some((w) => w.kind === 'did' && w.endedAt === undefined)

type Did = Extract<WorkItem, { kind: 'did' }>
const linesOf = ({ lines, failed }: Did) => (!lines || failed ? '' : lines.removed ? `+${lines.added} −${lines.removed} lines` : `${lines.added} line${lines.added === 1 ? '' : 's'}`)
/** The technical side of a call: the tool, what it was used on, and how much it changed. */
export const techOf = (w: Did): string => [w.tool, w.target, linesOf(w)].filter(Boolean).join(' · ')
