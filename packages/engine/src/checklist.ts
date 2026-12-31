import type { Status } from './status.js'
import type { Checklist } from './types.js'
import { firstOf } from './words.js'

export interface StepOf { number: number; of: number }

const MAX_STEPS = 20
const LONGEST_LESSON = 300
const LESSON_LINE = /^\[\[lesson\]\](.*)$/

/** Which of these lines are outside code blocks. */
function* outsideCode(lines: string[]): Generator<number> {
  let fence = '' // the marks that opened the current code block
  for (const [i, line] of lines.entries()) {
    const marks = /^\s*(`{3,}|~{3,})(.*)$/s.exec(line)
    if (!fence && marks) { fence = marks[1]!; continue }
    if (fence) {
      // Only the same kind of mark, at least as long and alone on its line, ends the block.
      if (marks?.[1]!.startsWith(fence) && !marks[2]!.trim()) fence = ''
      continue
    }
    yield i
  }
}

export function* plainLines(text: string): Generator<string> {
  const lines = text.split(/\r?\n/)
  for (const i of outsideCode(lines)) yield lines[i]!
}

/** The last `[[lesson]]` line of a message, as one line of at most 300 characters. */
export function lessonIn(text: string): string | undefined {
  let lesson: string | undefined
  for (const line of plainLines(text)) lesson = LESSON_LINE.exec(line)?.[1] ?? lesson
  lesson = lesson?.replace(/\s+/g, ' ').trim()
  if (!lesson) return undefined
  return lesson.length > LONGEST_LESSON ? `${firstOf(lesson, LONGEST_LESSON)}…` : lesson
}

/** The text without its `[[lesson]]` lines. Those inside code blocks stay. */
export function withoutLessons(text: string): string {
  const parts = text.split(/(?<=\n)/), lines = parts.map((p) => p.replace(/\r?\n$/, ''))
  for (const i of outsideCode(lines)) if (LESSON_LINE.test(lines[i]!)) parts[i] = ''
  return parts.join('')
}

/** Applies the `[[plan]]` and `[[step N/TOTAL]]` lines in one message to the checklist so far. */
export function updateChecklist(prev: Checklist | undefined, text: string): Checklist | undefined {
  let list = prev
  for (const line of plainLines(text)) {
    const plan = /^\[\[plan\]\](.*)$/.exec(line)
    if (plan) {
      const steps = plan[1]!.split('|').map((s) => s.trim()).filter(Boolean)
      const same = list !== undefined && steps.join('|') === list.steps.join('|')
      if (steps.length >= 2 && steps.length <= MAX_STEPS && !same) list = { steps, current: 0, revised: list !== undefined }
      continue
    }
    const step = /^\[\[step (\d+)\/(\d+)\]\]/.exec(line)
    if (step && list) {
      const n = Number(step[1])
      if (Number(step[2]) === list.steps.length && n >= 1 && n <= list.steps.length) list = { ...list, current: n }
    }
  }
  return list
}

/** The step being worked on. One that has a plan and hasn't said that it began is on the first. A finished run is on none. */
export const stepOf = (c: Checklist | undefined, status: Status): StepOf | null => (c && status !== 'finished' ? { number: Math.max(1, c.current), of: c.steps.length } : null)

/** Completed steps as a whole percentage. The step being worked on doesn't count as completed. */
export function percent(c: Checklist): number {
  return Math.round((Math.max(0, c.current - 1) / c.steps.length) * 100)
}
