import { PassThrough } from 'node:stream'
import { emitKeypressEvents } from 'node:readline'
import { describe, expect, test } from 'vitest'
import { reportReader, type Mouse } from '../src/mouse.js'

const ESC = '\x1b'
/** What comes out when these pieces come in one after the other: mouse reports, and the names of the other keys. */
function read(...pieces: string[]): (Mouse | string)[] {
  const stream = new PassThrough() as unknown as NodeJS.ReadStream, out: (Mouse | string)[] = [], readReport = reportReader()
  emitKeypressEvents(stream)
  stream.on('keypress', (_text, { name, sequence, ctrl }: { name?: string; sequence: string; ctrl?: boolean }) => {
    const report = readReport(sequence)
    if (report === undefined) out.push(ctrl ? `ctrl+${name}` : name ?? sequence)
    else if (report !== 'part') out.push(report)
  })
  for (const piece of pieces) stream.emit('data', Buffer.from(piece))
  return out
}
const click = (x: number, y: number): Mouse => ({ does: 'click', x, y })
const REPORT = `${ESC}[<0;12;5M`

test('a left click, counted from 0', () => expect(read(REPORT, `${ESC}[<0;1;1M`, `${ESC}[<0;223;100M`)).toEqual([click(11, 4), click(0, 0), click(222, 99)]))
test('the release of the left button', () => { expect(read(`${ESC}[<0;12;5m`)).toEqual([{ does: 'release', x: 11, y: 4 }]); expect(read(`${ESC}[<2;12;5m${ESC}[<64;12;5m${ESC}[<4;12;5m`)).toEqual([]) })
test('the wheel', () => expect(read(`${ESC}[<64;12;5M${ESC}[<65;12;5M`)).toEqual([{ does: 'up', x: 11, y: 4 }, { does: 'down', x: 11, y: 4 }]))
test.each([
  ['the middle button', '1;12;5M'], ['the right button', '2;12;5M'], ['Shift', '4;12;5M'], ['Alt', '8;12;5M'], ['Ctrl', '16;12;5M'], ['a drag', '32;12;5M'], ['a movement', '35;12;5M'],
  ['the wheel to the side', '66;12;5M'], ['the wheel with Ctrl', '80;12;5M'], ['a fourth button', '128;12;5M'], ['no numbers', 'M'], ['a number missing', '0;12M'], ['one too many', '0;1;2;3M'], ['empty numbers', ';;M'],
])('%s is taken out and does nothing', (_name, report) => expect(read(`${ESC}[<${report}`, 'f')).toEqual(['f']))

test('in two pieces, wherever it is cut', () => { for (let i = 1; i < REPORT.length; i++) expect(read(REPORT.slice(0, i), REPORT.slice(i)), `${i}`).toEqual([click(11, 4)]) })
test('sign by sign, several at once, and between keys', () => {
  expect(read(...REPORT)).toEqual([click(11, 4)]); expect(read(REPORT.repeat(3))).toEqual(Array(3).fill(click(11, 4)))
  expect(read(`f${REPORT}${ESC}[A${ESC}[<2;12;5m${REPORT}q`)).toEqual(['f', click(11, 4), 'up', click(11, 4), 'q'])
})
describe('a report that never ends', () => {
  const starts = [`${ESC}[<`, `${ESC}[<0`, `${ESC}[<0;12;`, `${ESC}[<0;12;5`, `${ESC}[<${'9'.repeat(100_000)}`, `${ESC}[M`, `${ESC}[M ,`]
  test.each([['\x03', 'ctrl+c'], [`${ESC}[A`, 'up'], [`${ESC}[200~`, 'paste-start'], [REPORT, click(11, 4)]] as const)('lets %j through', (keys, name) => { for (const start of starts) expect(read(start, keys).at(-1), start.slice(0, 20)).toEqual(name) })
  test('lets letters through', () => { for (const start of starts.slice(0, 5)) expect(read(start, 'q').at(-1)).toBe('q') })
  // Any letter can belong to the older form, so only time tells. That is up to the app.
  test('of the older form takes the next three letters, and no more', () => { expect(read(starts[5]!, 'qqqf')).toEqual(['f']); expect(read(starts[6]!, 'qf')).toEqual(['f']) })
})
test('huge numbers and nonsense hit nothing', () => {
  expect(read(`${ESC}[<0;999999;1M`)).toEqual([click(999_998, 0)])
  expect(read(`${ESC}[<0;${'9'.repeat(100_000)};1M`).filter((r) => typeof r === 'object')).toEqual([]); expect(read(`${ESC}[<0;-1;x5M`).filter((r) => typeof r === 'object')).toEqual([])
})
// Column 81 would be a "q", and column 38 an "f".
test('the older form of some terminals does not act as keys', () => { expect(read(`${ESC}[M q!`, `${ESC}[M#q!`, `${ESC}[M F!`, 'f')).toEqual(['f']) })
