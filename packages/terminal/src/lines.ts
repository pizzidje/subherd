import { BLUE } from './cards.js'
import { wrap, type Grid, type Style } from './grid.js'

/** A piece of text and where it starts, with the most columns it may take. */
export type Span = [x: number, text: string, style?: Style, max?: number]
export type Line = Span[]

export const BOLD: Style = { bold: true }, DIM: Style = { dim: true }
/** Points out a line, like the marker of a row. */
export const MARK: Span = [0, '>', { fg: BLUE, bold: true }]

/** A text over as many lines as it needs, up to the column `end`. */
export const paragraph = (x: number, end: number, text: string, style?: Style): Line[] => wrap(text, Math.max(1, end - x)).map((part) => [[x, part, style]])

export function drawLines(g: Grid, y: number, lines: Line[], x = 0): void {
  lines.forEach((line, i) => { for (const [at, text, style, max] of line) g.text(x + at, y + i, text, style, max) })
}
