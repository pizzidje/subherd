import { expect, test } from 'vitest'
import { Grid } from '../src/grid.js'
import { changes, redraw } from '../src/screen.js'

/** A screen like xterm's: after the last column the cursor stays on it, so erasing from there takes the last letter. */
function screen(width: number, height: number, output: string, before = '#'): string[] {
  const cells = Array.from({ length: height }, () => new Array<string>(width).fill(before))
  let x = 0, y = 0
  for (const [part] of output.matchAll(/\x1b\[[0-9;]*[A-Za-z]|[^]/gu)) {
    const at = Math.min(x, width - 1)
    if (part === '\x1b[H') x = y = 0
    else if (/^\x1b.*H$/.test(part)) { x = 0; y = parseInt(part.slice(2)) - 1 }
    else if (part === '\x1b[K') cells[y]!.fill(' ', at)
    else if (part === '\x1b[J') { cells[y]!.fill(' ', at); for (const row of cells.slice(y + 1)) row.fill(' ') }
    else if (part === '\r') x = 0
    else if (part === '\n') y++
    else if (!part.startsWith('\x1b')) { cells[y]![at] = part; x = at + 1 }
  }
  return cells.map((row) => row.join(''))
}

test('a full line keeps its last column, also the last line', () => {
  const g = new Grid(6, 3); for (let y = 0; y < 3; y++) g.text(0, y, `3m 1${y}s`, { dim: true })
  for (const depth of [1, 24] as const) expect(screen(6, 3, redraw(g.lines(depth)))).toEqual(['3m 10s', '3m 11s', '3m 12s'])
})
test('nothing of the picture before stays', () => expect(screen(6, 4, redraw(['ab', '', 'c']))).toEqual(['ab    ', '      ', 'c     ', '      ']))
test('erasing always comes before the text of a line', () => expect(redraw(['ab', 'cd'])).toBe('\x1b[H\x1b[Kab\r\n\x1b[Jcd'))
test('without lines the screen is empty', () => expect(screen(3, 2, redraw([]))).toEqual(['   ', '   ']))

test('changes writes only the lines that are different, each cleared before its text', () => {
  expect(changes(['ab', 'cd', 'ef'], ['ab', 'xy', 'ef'])).toBe('\x1b[2;1H\x1b[Kxy'); expect(changes(['ab'], ['ab'])).toBe('')
  expect(screen(6, 3, `${redraw(['3m 10s', 'b', 'c'])}${changes(['3m 10s', 'b', 'c'], ['3m 11s', 'b', '5m 59s'])}`)).toEqual(['3m 11s', 'b     ', '5m 59s'])
})
