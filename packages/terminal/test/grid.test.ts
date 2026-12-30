import stringWidth from 'string-width'
import { describe, expect, test, vi } from 'vitest'
import { columnsOf, Grid, OWN_SIGNS, wrap, type Style } from '../src/grid.js'

/** The real one, but it can be asked how often it was used. */
vi.mock('string-width', async (original) => ({ default: vi.fn((await original<{ default: typeof stringWidth }>()).default) }))

const DEPTHS = [1, 4, 8, 24] as const
const codes = /\x1b\[[0-9;]*m/g
/** A grid with one text on it, between two borders. */
function framed(text: string, width = 12, style?: Style) {
  const g = new Grid(width, 1)
  g.text(0, 0, '│'); g.text(width - 1, 0, '│')
  const used = g.text(1, 0, text, style, width - 2)
  return { g, used, line: g.plain()[0]! }
}
/** What a text looks like on a wide grid. */
const shown = (text: string) => { const g = new Grid(60, 1); const used = g.text(0, 0, text); return { text: g.plain()[0]!.trimEnd(), used } }

const HOSTILE: Record<string, string> = {
  'a window title': 'a\x1b]0;x\x07b', 'a title ended with ST': 'a\x1b]0;x\x1b\\b', 'an unfinished title': 'a\x1b]0;x', 'clear the screen': 'a\x1b[2Jb', 'clear the screen, C1': 'a\x9b2Jb', 'a title, C1': 'a\x9d0;x\x9cb',
  'a device command': 'a\x1bP$q"p\x1b\\b', 'a link': '\x1b]8;;https://example.com\x07a\x1b]8;;\x07b', 'an Escape split by a hidden sign': 'a\x1b\u200b[2Jb', 'an Escape in an Escape': 'a\x1b\x1b[2J[2Jb', 'only an Escape': '\x1b',
  'line breaks': 'a\r\nb\rc\nd', 'line and paragraph separators': 'a\u2028b\u2029c\x85d', 'a tab and a backspace': 'a\tb\x08\x08\x08c', 'NUL, DEL and shift out': 'a\x00\x7f\x0eb', 'every C0 and C1': Array.from({ length: 32 }, (_, i) => String.fromCharCode(i, i + 128)).join('a'),
  'direction marks': 'a\u200e\u200f\u061c\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069b', 'zero-width characters': 'a\u200b\u200c\u200d\u2060\ufeff\u00ad\u034f\u180eb', 'lone surrogates': 'a\ud83d b\ude00', 'tag characters': `a${String.fromCodePoint(0xe0001, 0xe0041, 0xe007f)}b`,
  'variation selectors': 'a\ufe0f\ufe0e❤\ufe0f⌚\ufe0e\u{e0100}b', 'a thousand accents': `a${'\u0301'.repeat(1_000)}b`, 'accents with nothing below them': '\u0301\u0301ab', 'fillers': 'a\u115f\u1160\u3164\uffa0b', 'unassigned and private': 'a\u0378\uffff\u{10ffff}\ue0a0b',
  '10,000 letters': 'x'.repeat(10_000), 'Chinese': '一个非常长的中文名字'.repeat(20), 'emoji': '👨‍👩‍👧👍🏽🇮🇹🏳️‍🌈1️⃣🦊🫠'.repeat(9), 'Hindi and Thai': 'हिन्दी क्षत्रिय ทำงาน', 'Hebrew and Arabic': 'שָׁלוֹם مرحبا', 'jamo': '\u1112\u1161\u11ab\u1161',
}

describe.each(Object.entries(HOSTILE))('%s', (_name, text) => {
  test('no control character and nothing invisible gets through', () => {
    const { g } = framed(text)
    for (const depth of DEPTHS) expect(g.lines(depth).join('').replace(codes, '')).not.toMatch(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u)
    expect(g.plain().join('')).not.toMatch(/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u)
  })
  test('both borders stay in place at every width', () => {
    for (let width = 2; width < 30; width++) {
      const { line, used } = framed(text, width)
      expect([stringWidth(line), line[0], line.at(-1)], `${width}`).toEqual([width, '│', '│'])
      expect(used).toBeLessThanOrEqual(width - 2)
    }
  })
})

test('commands are removed with their contents, and line breaks become one space', () => {
  expect(shown('a\x1b]0;evil\x07b\x1b[2Jc\x9b2Jd').text).toBe('abcd')
  expect(shown('a\r\n\tb\u2028c').text).toBe('a b c')
})
test.each([
  ['日本', 4, '日本'], ['é', 1, 'é'], ['e\u0301', 1, 'é'], ['x\u0301', 1, 'x\u0301'], ['🦊', 2, '🦊'], ['👨‍👩‍👧', 2, '👨'], ['👍🏽', 2, '👍'], ['🇮🇹', 2, 'IT'], ['❤️', 1, '❤'], ['1️⃣', 1, '1'], ['ทำ', 2, 'ท\u0e4d\u0e32'], ['한국', 4, '한국'], ['ｶﾞ', 2, 'ガ'], ['क्ष', 2, 'क्ष'], ['🫠', 1, '□'], ['⌚\ufe0e', 2, '⌚'],
])('%s takes %i columns', (text, columns, looks) => expect(shown(text)).toEqual({ text: looks, used: columns }))
describe('the signs that the app draws itself', () => {
  test.each([...OWN_SIGNS])('%s takes the one column that measuring gives it', (sign) => {
    expect(columnsOf(sign)).toBe(1)
    // Next to a letter that is not a known sign, everything is measured.
    vi.mocked(stringWidth).mockClear(); expect(shown(`${sign}é`)).toEqual({ text: `${sign}é`, used: 2 }); expect(stringWidth).toHaveBeenCalledWith(sign)
  })
  test('are not measured each time', () => {
    vi.mocked(stringWidth).mockClear(); expect(shown(`${OWN_SIGNS} abc`)).toEqual({ text: `${OWN_SIGNS} abc`, used: [...OWN_SIGNS].length + 4 }); expect(stringWidth).not.toHaveBeenCalled()
  })
  test.each([['日', 2, '日'], ['🦊', 2, '🦊'], ['👨‍👩‍👧', 2, '👨'], ['🫠', 1, '□'], ['e\u0301', 1, 'é'], ['x\u0301', 1, 'x\u0301'], ['\u0301', 0, '\u0301'], ['\u200b', 0, '']])('leave %s next to them as wide as it is', (text, columns, looks) => {
    expect(shown(`│${text}█`)).toEqual({ text: `│${looks}█`, used: columns + 2 }); expect(columnsOf(`${text}─`)).toBe(columns + 1)
  })
})
test('a letter keeps a few marks, not a thousand', () => expect(shown(`x${'\u0301'.repeat(1_000)}`).text).toBe(`x${'\u0301'.repeat(3)}`))

test('long text ends in an ellipsis within its columns', () => {
  const g = new Grid(20, 1)
  expect([g.text(0, 0, 'my-bug-finder', {}, 13), g.plain()[0]!.trimEnd()]).toEqual([13, 'my-bug-finder'])
  expect([g.text(0, 0, 'my-bug-finders', {}, 13), g.plain()[0]!.trimEnd()]).toEqual([13, 'my-bug-finde…'])
  expect(g.text(0, 0, 'abc', {}, 0)).toBe(0)
})
test('without a limit, text is cut at the edge of the grid', () => { const g = new Grid(5, 1); g.text(2, 0, 'abcdef'); expect(g.plain()).toEqual(['  ab…']) })
test('a wide character is never cut in half', () => {
  const g = new Grid(8, 1)
  expect(g.text(0, 0, '日本語', {}, 4)).toBe(3)
  expect(g.plain()).toEqual(['日…     '])
  const left = new Grid(4, 1); left.text(-1, 0, '日本'); expect(left.plain()).toEqual([' 本 '])
  const right = new Grid(1, 1); right.text(0, 0, '日'); expect(right.plain()).toEqual(['…'])
})
test('drawing over half of a wide character clears the other half', () => {
  const g = new Grid(6, 1); g.text(0, 0, '日本語')
  g.text(1, 0, 'x'); expect(g.plain()).toEqual([' x本語'])
  g.text(2, 0, 'y'); expect(g.plain()).toEqual([' xy 語'])
  g.pixel(4, 0, '#FFFFFF'); expect(g.plain()).toEqual([' xy ▀ '])
  g.text(3, 0, '日'); expect(g.plain()).toEqual([' xy日 '])
})
test('nothing is drawn outside the grid', () => {
  const g = new Grid(4, 2)
  for (const [x, y] of [[0, -1], [0, 2], [4, 0], [99, 0], [-9, 0]] as const) g.text(x, y, 'abc')
  for (const [x, y] of [[-1, 0], [4, 0], [0, -1], [0, 4]] as const) g.pixel(x, y, '#FFFFFF')
  expect(g.plain()).toEqual(['    ', '    '])
  g.text(-2, 0, 'abcd'); expect(g.plain()[0]).toBe('cd  ')
})
test('a pixel is half a cell high', () => {
  const g = new Grid(4, 1)
  g.pixel(0, 0, '#FF0000'); g.pixel(1, 1, '#FF0000'); g.pixel(2, 0, '#FF0000'); g.pixel(2, 1, '#FF0000'); g.pixel(3, 0, '#FF0000'); g.pixel(3, 1, '#0000FF')
  expect(g.plain()).toEqual(['▀▄█▀'])
  expect(g.lines(24)).toEqual(['\x1b[0;38;2;255;0;0m▀▄█\x1b[0;38;2;255;0;0;48;2;0;0;255m▀\x1b[0m'])
  g.text(0, 0, 'a'); expect(g.plain()).toEqual(['a▄█▀'])
})
test('without colours pixels are left out, because they would be one white spot', () => {
  const g = new Grid(3, 1); g.pixel(0, 0, '#FF0000'); g.text(1, 0, 'a', { fg: '#FF0000', bold: true })
  expect(g.lines(1)).toEqual([' \x1b[0;1ma\x1b[0m '])
})
test('a style ends where its text ends, also at the end of a line', () => {
  const g = new Grid(4, 2); g.text(0, 0, 'ab', { bold: true, dim: true, inverse: true, fg: '#0A84FF' }); g.text(0, 1, 'full', { dim: true })
  expect(g.lines(24)).toEqual(['\x1b[0;1;2;7;38;2;10;132;255mab\x1b[0m  ', '\x1b[0;2mfull\x1b[0m'])
})
test('a grid without room is empty', () => { expect(new Grid(0, 0).lines(24)).toEqual([]); const g = new Grid(0, 1); g.text(0, 0, 'a'); expect(g.lines(24)).toEqual(['']) })

describe('wrap', () => {
  test('breaks between words, and long words where they must', () => {
    expect(wrap('Check that it is not going in circles.', 14)).toEqual(['Check that it', 'is not going', 'in circles.']); expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']); expect(wrap('see /a/very/long/path', 8)).toEqual(['see', '/a/very/', 'long/pat', 'h'])
  })
  test('keeps line breaks and what stands before a line', () => expect(wrap('One\r\n\n  - two\u2028three', 20)).toEqual(['One', '', '  - two', 'three']))
  test('counts columns, not letters', () => expect(wrap('一个非常长', 5)).toEqual(['一个', '非常', '长']))
  test('an empty text is one empty line', () => expect(wrap('', 5)).toEqual(['']))
  test.each(Object.entries(HOSTILE))('%s fits', (_name, text) => { for (const width of [2, 7, 30]) for (const line of wrap(text, width)) { const g = new Grid(60, 1); expect(g.text(0, 0, line)).toBeLessThanOrEqual(width); expect(line).not.toMatch(/[\p{Cc}]/u) } })
})

test('knows what was put where, the last one first', () => {
  const g = new Grid(10, 4), hint = (key: 'q' | 'f') => ({ kind: 'hint' as const, key, place: 'cards' as const })
  g.mark(2, 1, 3, 2, hint('q')); g.mark(4, 2, 99, 99, hint('f'))
  const key = (x: number, y: number) => { const target = g.targetAt(x, y); return target?.kind === 'hint' ? target.key : undefined }
  expect([key(2, 1), key(4, 1), key(3, 2), key(4, 2), key(9, 3)]).toEqual(['q', 'q', 'q', 'f', 'f'])
  for (const [x, y] of [[1, 1], [5, 1], [2, 0], [2, 3], [10, 3], [9, 4], [-1, -1], [1e21, 1], [NaN, 1]] as const) expect(key(x, y), `${x} ${y}`).toBeUndefined()
  // What is scrolled out above still has its mark.
  g.mark(-2, -3, 4, 4, hint('q')); expect([key(0, 0), key(0, -1), key(-1, 0), key(-2, -3)]).toEqual(['q', undefined, undefined, undefined])
  g.mark(0, 2, 10, 1); expect([key(4, 2), key(4, 1), key(4, 3)]).toEqual([undefined, 'q', 'f'])
})
