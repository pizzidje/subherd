import { AGENT_WROTE, CHECK_IT, type FeedbackItem, type FeedbackLabel } from '@subherd/engine/browser'
import { BOLD, DIM, MARK, paragraph, type Line } from './lines.js'

const LABELS: FeedbackLabel[] = ['This run', 'Instructions', 'Keep or discard']

/** Where something that can be selected stands. `top` includes the headings above it, and `end` is the line after it. */
export interface Spot { id: string; x: number; y: number; width: number; top: number; end: number }

/** What to improve or reconsider, grouped by its labels, as lines of this width. */
export function feedbackLines(items: FeedbackItem[], width: number, selected?: string): { lines: Line[]; at: Spot[] } {
  if (!items.length) return { lines: paragraph(0, width, 'Nothing to improve right now.'), at: [] }
  const lines: Line[] = [], at: Spot[] = []
  for (const label of LABELS) {
    const found = items.filter((i) => i.label === label)
    let top = lines.length
    if (found.length) lines.push([[0, label, BOLD]])
    for (const { id, agentType, what, todo, fromAgent } of found) {
      const y = lines.length
      lines.push([...(id === selected ? [MARK] : []), [2, agentType, BOLD, width - 2]], ...paragraph(2, width, fromAgent ? `${AGENT_WROTE} ${what}` : what), ...(fromAgent ? paragraph(2, width, CHECK_IT, DIM) : []), ...paragraph(2, width, todo, DIM))
      lines.push([])
      at.push({ id, x: 0, y, width, top, end: lines.length })
      top = lines.length
    }
  }
  return { lines, at }
}
