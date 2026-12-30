import { withoutCommands } from '@subherd/engine'
import stringWidth from 'string-width'
import { sgr, type Depth } from './colour.js'
import type { Target } from './model.js'

export interface Style { fg?: string; dim?: boolean; bold?: boolean; inverse?: boolean }

type Cell =
  | { kind: 'text'; text: string; style: Style }
  /** The second column of a wide character. */
  | { kind: 'rest' }
  | { kind: 'pixels'; top?: string; bottom?: string }

const BLANK: Cell = { kind: 'text', text: ' ', style: {} }
const MOST_MARKS = 3

const BREAKS = /[\t-\r\x85\u2028\u2029]+/g
const LINE_BREAK = /\r\n|[\n-\r\x85\u2028\u2029]/
/** What the app draws borders, gauges, statuses and cut-off texts with. Every terminal gives each of them one column. */
export const OWN_SIGNS = '─│╭╮╰╯═║╔╗╚╝█▀▄▏▎▍▌▋▊▉►▲○–×■✓…'
const SIMPLE = new RegExp(`^[ -~${OWN_SIGNS}]*$`)
const FLAG_LETTERS = /\p{Regional_Indicator}/gu
const JOINED_EMOJI = /(\p{Extended_Pictographic})[\p{Emoji_Modifier}\ufe0f]*(?:\u200d\p{Extended_Pictographic}[\p{Emoji_Modifier}\ufe0f]*)+/gu
const HALF_KANA = /[\uff61-\uff9f]+/g
/** Control characters, halves of characters, direction marks, zero-width signs and tags, and what some terminals give a column and others don't. */
const UNSEEN = /[\p{C}\p{Default_Ignorable_Code_Point}\p{Me}\p{Mc}\p{Emoji_Modifier}\u1160-\u11ff\ud7b0-\ud7ff]/gu
/** Marks that VS Code gives a column of their own. */
const NEW_MARKS = /(?=\p{Mn})[\u0897-\u089f\u08ca-\u08d2\u0b55\u0c3c\u0d81\u0ece\u1abf-\u1ace\u1dfa\ua82c\u{10000}-\u{1ffff}]/gu
/** Wide characters from after 2018, mostly emoji. VS Code still gives them one column. */
const NEW_WIDE = /[\u2630-\u2637\u268a-\u268f\u2ffc-\u2fff\u31bb-\u31bf\u31e4-\u31ef\u4dc0-\u4dff\u{18af3}-\u{18dff}\u{1aff0}-\u{1afff}\u{1b11f}-\u{1b155}\u{1d300}-\u{1d376}\u{1f6d6}-\u{1f6df}\u{1f6fb}-\u{1f6ff}\u{1f7f0}\u{1f90c}\u{1f93b}\u{1f946}\u{1f972}\u{1f977}-\u{1f979}\u{1f9a3}\u{1f9a4}\u{1f9ab}-\u{1f9ad}\u{1f9cb}\u{1f9cc}\u{1fa74}-\u{1faff}]/gu

/**
 * Text without commands, and only with characters that every terminal gives the same number of columns:
 * a family becomes its first member, a flag its two letters, and a character that is too new a square.
 */
function clean(text: string): string {
  return withoutCommands(text)
    .replace(BREAKS, ' ')
    .normalize('NFC')
    .replace(HALF_KANA, (kana) => kana.normalize('NFKC'))
    // The Thai and Lao "am" is a mark and a letter in one.
    .replaceAll('\u0e33', '\u0e4d\u0e32').replaceAll('\u0eb3', '\u0ecd\u0eb2')
    .replace(FLAG_LETTERS, (letter) => String.fromCharCode(letter.codePointAt(0)! - 0x1f1e6 + 65))
    .replace(JOINED_EMOJI, '$1')
    .replace(UNSEEN, '')
    .replace(NEW_MARKS, '')
    .replace(NEW_WIDE, '□')
}

/** Letters with the marks on them. Marks without a letter would land on whatever is to their left, so they are left out. */
function* letters(text: string): Generator<{ text: string; width: number }> {
  // Most text is like this, and measuring takes far longer than drawing.
  if (SIMPLE.test(text)) { for (const letter of text) yield { text: letter, width: 1 }; return }
  for (const [, letter, marks] of clean(text).matchAll(/(\P{Mn})(\p{Mn}*)/gu)) {
    const width = stringWidth(letter!)
    if (width > 0) yield { text: letter! + [...marks!].slice(0, MOST_MARKS).join(''), width }
  }
}

/** How many columns a text takes on the grid. */
export function columnsOf(text: string): number {
  let columns = 0
  for (const { width } of letters(text)) columns += width
  return columns
}

/** Text as lines of at most this many columns, broken between words where possible. To get on the screen, each of them still goes through `Grid.text`. */
export function wrap(text: string, width: number): string[] {
  return withoutCommands(text).split(LINE_BREAK).flatMap((part) => {
    const lines: string[] = []
    let line = '', used = 0
    /** Columns up to and including the last space. */
    let words = 0
    for (const letter of letters(part)) {
      if (used + letter.width > width && line) {
        const space = letter.text === ' ' ? -1 : line.lastIndexOf(' ')
        const breaks = space > 0 && line.slice(0, space).trim() !== ''
        lines.push(breaks ? line.slice(0, space) : line)
        line = breaks ? line.slice(space + 1) : ''
        used = breaks ? used - words : 0
        words = 0
        if (letter.text === ' ') continue
      }
      line += letter.text
      used += letter.width
      if (letter.text === ' ') words = used
    }
    return [...lines, line]
  })
}

function codes({ fg, bold, dim, inverse }: Style, bg: string | undefined, depth: Depth): string {
  return [bold && '1', dim && '2', inverse && '7', fg && sgr(fg, 'fg', depth), bg && sgr(bg, 'bg', depth)].filter(Boolean).join(';')
}

/** The screen as character cells. Nothing reaches the terminal in any other way. */
export class Grid {
  private readonly rows: Cell[][]
  private readonly marks: { x: number; y: number; width: number; height: number; target?: Target }[] = []

  constructor(readonly width: number, readonly height: number) {
    this.rows = Array.from({ length: height }, () => new Array<Cell>(width).fill(BLANK))
  }

  /** The only way for text to get on the screen. Cuts at `max` columns with "…" and returns the columns used. */
  text(x: number, y: number, text: string, style: Style = {}, max = Infinity): number {
    const room = Math.min(max, this.width - x)
    const fitting: { text: string; width: number }[] = []
    let used = 0
    for (const letter of letters(text)) {
      if (used + letter.width > room) {
        while (fitting.length && used + 1 > room) used -= fitting.pop()!.width
        if (room >= 1) { fitting.push({ text: '…', width: 1 }); used++ }
        break
      }
      fitting.push(letter)
      used += letter.width
    }
    for (const { text, width } of fitting) {
      // Half a character can't be shown.
      if (x >= 0) this.put(x, y, { kind: 'text', text, style })
      else if (x + width > 0) this.put(0, y, BLANK)
      if (x >= 0 && width === 2) this.put(x + 1, y, { kind: 'rest' })
      x += width
    }
    return used
  }

  /** Says what a click in this area hits, or that it hits nothing, whatever was said about it before. */
  mark(x: number, y: number, width: number, height: number, target?: Target): void { this.marks.push({ x, y, width, height, target }) }

  targetAt(x: number, y: number): Target | undefined {
    // What is scrolled out has its mark outside the screen.
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return undefined
    return this.marks.findLast((m) => x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height)?.target
  }

  /** One pixel is half a cell high. */
  pixel(x: number, y: number, colour: string): void {
    const row = Math.floor(y / 2)
    const old = this.rows[row]?.[x]
    if (old) this.put(x, row, { ...(old.kind === 'pixels' ? old : { kind: 'pixels' }), [y % 2 ? 'bottom' : 'top']: colour })
  }

  private put(x: number, y: number, cell: Cell): void {
    const row = this.rows[y]
    const old = row?.[x]
    if (!row || !old) return
    // Never leave half of a wide character behind.
    if (old.kind === 'rest' && cell.kind !== 'rest') row[x - 1] = BLANK
    if (row[x + 1]?.kind === 'rest') row[x + 1] = BLANK
    row[x] = cell
  }

  /** The lines for a terminal. The only commands in them are for colour, and each line ends without any. */
  lines(depth: Depth): string[] {
    return this.rows.map((row) => {
      let line = '', last = ''
      for (const cell of row) {
        if (cell.kind === 'rest') continue
        const [text, now] = this.look(cell, depth)
        if (now !== last) line += `\x1b[0${now && `;${now}`}m`
        line += text
        last = now
      }
      return last ? `${line}\x1b[0m` : line
    })
  }

  private look(cell: Exclude<Cell, { kind: 'rest' }>, depth: Depth): [text: string, codes: string] {
    if (cell.kind === 'text') return [cell.text, codes(cell.style, undefined, depth)]
    // Without colours a picture would be one white spot.
    if (depth === 1) return [' ', '']
    const { top, bottom } = cell
    return [shape(cell), codes({ fg: top ?? bottom }, top && bottom !== top ? bottom : undefined, depth)]
  }

  /** The lines without colours, with the shapes of pictures. */
  plain(): string[] {
    return this.rows.map((row) => row.map((cell) => (cell.kind === 'text' ? cell.text : cell.kind === 'pixels' ? shape(cell) : '')).join(''))
  }
}

function shape({ top, bottom }: { top?: string; bottom?: string }): string {
  return top === bottom ? '█' : top ? '▀' : '▄'
}
