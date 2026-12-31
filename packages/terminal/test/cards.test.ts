import { join } from 'node:path'
import { build } from 'esbuild'
import stringWidth from 'string-width'
import { describe, expect, test } from 'vitest'
import type { Card, Status } from '@subherd/engine/browser'
import { STATUS_WORD } from '../../ui/src/card-text.js'
import { lookOf } from '../../ui/src/mascots/looks.js'
import { card, finished, NOW } from '../../ui/test/made-up.js'
import { CARD, drawCard, drawRow } from '../src/cards.js'
import { Grid } from '../src/grid.js'

const long: Partial<Card> = { status: 'long-step', openCall: { name: 'Bash', startedAt: NOW - 12 * 60_000 } }
const STATUSES = Object.keys(STATUS_WORD) as Status[]
interface Options { beat?: number; selected?: boolean; still?: boolean }
function drawn(over: Partial<Card> = {}, { beat = 0, selected = false, still = false }: Options = {}): Grid {
  const g = new Grid(CARD.width, CARD.height), c = card(over)
  drawCard(g, 0, 0, { card: c, look: lookOf('my-bug-finder'), now: NOW, beat, selected, still })
  return g
}
/** The six lines beside the mascot. */
const words = (over?: Partial<Card>, options?: Options) => drawn(over, options).plain().slice(1, -1).map((l) => l.slice(14, -1).trimEnd())
const gauge = (over?: Partial<Card>, options?: Options) => words(over, options)[3]!
const row = (over: Partial<Card> = {}, width = 90, selected = false, longest = 22) => { const g = new Grid(width, 1); drawRow(g, 0, 0, width, { card: card(over), now: NOW, selected, longest }); return g.plain()[0]! }

test('a card in full', () => {
  expect(drawn({ action: 'Editing cart.test.ts' }).plain()).toMatchInlineSnapshot(`
    [
      "╭────────────────────────────────────╮",
      "│▄▄▄▄▄▄▄▄▄▄▄▄ my-bug-finder          │",
      "│▀██▀████▀██▀ Running tests          │",
      "│█▀█▀████▀█▀█ Editing cart.test.ts   │",
      "│  ▄▀████▀▄   ████████▌──────── 50%  │",
      "│  █▀▀▀▀▀▀█   ► Working              │",
      "│  █▀▀▀▀▀▀█   210k  9m 40s           │",
      "╰────────────────────────────────────╯",
    ]
  `)
})
test('the words stand beside the mascot, one under the other', () => {
  expect(words({ action: 'Editing cart.test.ts', rounds: 3 })).toEqual(['my-bug-finder', 'Running tests', 'Round 3', '████████▌──────── 50%', '► Working', '210k  9m 40s'])
  expect(words(long)).toEqual(['my-bug-finder', 'Bash, 12 min', 'maybe waiting or stuck', '████████▌──────── 50%', '▲ Long step', '210k  9m 40s'])
  expect(words({ overLimit: 200_000 })[2]).toBe('Over your 200k limit')
  expect(words()[2]).toBe('')
})
test('nothing touches the border on the right', () => {
  const lines = drawn({ agentType: 'x'.repeat(99), activity: 'y'.repeat(99), action: 'z'.repeat(99), progress: 100 }).plain().slice(1, -1)
  expect(lines.map((l) => l.slice(-2))).toEqual(Array(6).fill(' │'))
})
test('each status has its own word and symbol', () => {
  const marks = STATUSES.map((status) => words({ status })[4]!)
  expect(marks.map((m) => m.slice(2))).toEqual(STATUSES.map((s) => STATUS_WORD[s])); expect(new Set(marks.map((m) => m[0])).size).toBe(STATUSES.length)
})

test.each([
  [0, '───────────────── 0%'], [1, '▏──────────────── 1%'], [25, '████▎──────────── 25%'], [75, '████████████▊──── 75%'], [99, '████████████████▉ 99%'], [100, '█████████████████ 100%'],
])('at %i% the gauge is %s', (progress, looks) => expect(gauge({ progress })).toBe(looks))
test.each([
  [0, 1, 2, '────────── Step 1 of 2'], [50, 2, 2, '█████───── 50%, 2 of 2'], [0, 1, 12, '──────── Step 1 of 12'], [92, 12, 12, '███████▍ 92%, 12 of 12'],
])('at %i%, on step %i of %i, the gauge is %s', (progress, number, of, looks) => { expect(gauge({ progress, step: { number, of } })).toBe(looks) })
test('a row says the step instead of 0%, where it has room for words', () => {
  const step = { number: 1, of: 2 }; expect(row({ progress: 0, step })).toContain('Step 1 of 2: Running tests'); expect(row({ progress: 0, step })).not.toContain('0%')
  expect(row({ progress: 0, step }, 60)).toContain(' 0%'); expect(row({ progress: 50, step: { number: 2, of: 2 } })).toBe(row())
})
test('only 0% is empty and only 100% is full', () => {
  for (let progress = 1; progress < 100; progress++) { const bar = gauge({ progress }).slice(0, 17); expect(bar, `${progress}`).toMatch(/^█*[▏▎▍▌▋▊▉]?─*$/); expect(bar).not.toBe('─'.repeat(17)); expect(bar).not.toBe('█'.repeat(17)) }
})
describe('without a percentage', () => {
  const none = { progress: null }
  test('the gauge is empty and stands still, whatever the agent does', () => { for (const status of STATUSES) for (const beat of [0, 1, 9]) expect(gauge({ ...none, status }, { beat }), status).toBe('─'.repeat(17)) })
  test('with one, it does not move by itself either', () => { for (const status of STATUSES) expect(new Set([0, 1, 2, 14, 15].map((beat) => gauge({ status, progress: 42 }, { beat }))).size, status).toBe(1) })
  test('no digit or percent sign appears', () => {
    for (const status of STATUSES) { expect(gauge({ ...none, status })).not.toMatch(/[\d%]/); expect(words({ ...none, status }).join()).not.toContain('%'); expect(row({ ...none, status, activity: 'Reading' })).not.toMatch(/%|\d.*Reading/) }
  })
})

test('a selected card has a double border', () => {
  const [plain, selected] = [drawn(), drawn({}, { selected: true })].map((g) => g.plain())
  expect([plain![0], plain!.at(-1)]).toEqual([`╭${'─'.repeat(36)}╮`, `╰${'─'.repeat(36)}╯`]); expect([selected![0], selected!.at(-1)]).toEqual([`╔${'═'.repeat(36)}╗`, `╚${'═'.repeat(36)}╝`])
  expect(selected!.slice(1, -1).map((l) => l[0]! + l.at(-1))).toEqual(Array(6).fill('║║'))
  expect(selected!.slice(1, -1).map((l) => l.slice(1, -1))).toEqual(plain!.slice(1, -1).map((l) => l.slice(1, -1)))
})
test('the mascot moves once a second, unless it is stopped or everything stands still', () => {
  const picture = (beat: number, over: Partial<Card> = {}, still = false) => drawn(over, { beat, still }).lines(24).join('\n')
  expect(picture(1)).not.toBe(picture(0)); expect(picture(2)).toBe(picture(0))
  expect(picture(1, {}, true)).toBe(picture(0, {}, true)); expect(picture(1, { status: 'stopped' })).toBe(picture(0, { status: 'stopped' }))
})

const HOSTILE = ['x'.repeat(10_000), '一个非常长的中文名字代理人用来检查边框', 'a\x1b]0;x\x07\x1b[2J\x1b[31mb\x9b2J', 'a\r\n\tb\u2028c', '\u202eevil\u2066', '👨‍👩‍👧👍🏽🇮🇹❤️🫠'.repeat(9), `a${'\u0301'.repeat(5_000)}`, 'हिन्दी', '\ud83d', '']
test.each(HOSTILE)('the text %j moves no border', (text) => {
  const over = { agentType: text, activity: text, action: text, openCall: { name: text, startedAt: NOW } }
  for (const status of STATUSES) {
    const g = new Grid(80, CARD.height), o = { look: lookOf(text), now: NOW, beat: 1, selected: false, still: false }
    drawCard(g, 0, 0, { ...o, card: card({ ...over, status }) }); drawCard(g, 40, 0, { ...o, card: card({ status }) })
    const alone = new Grid(80, CARD.height); drawCard(alone, 40, 0, { ...o, card: card({ status }) })
    g.plain().forEach((line, y) => {
      const edge = y === 0 ? '╭╮' : y === 7 ? '╰╯' : '││'
      expect([stringWidth(line), line[0], line.at(-1)]).toEqual([80, edge[0], ' '])
      // Everything from the second card on stays where it was, so the first card is exactly as wide as it should be.
      const second = alone.plain()[y]!.slice(40); expect(line.endsWith(`${edge[1]}  ${second}`), line).toBe(true)
    })
    for (const depth of [1, 4, 8, 24] as const) expect(g.lines(depth).join('').replace(/\x1b\[[0-9;]*m/g, '')).not.toMatch(/[\p{C}\p{Zl}\p{Zp}]/u)
    for (const width of [40, 60, 80, 120]) expect(stringWidth(row({ ...over, status }, width))).toBe(width)
  }
})
test('without colours everything can be read and the mascot is left out', () => {
  const lines = drawn({ ...long, progress: 50 }).lines(1).map((l) => l.replace(/\x1b\[[0-9;]*m/g, ''))
  expect(lines[1]).toBe(`│${' '.repeat(13)}my-bug-finder${' '.repeat(10)}│`)
  expect(lines.slice(1, -1).map((l) => l.slice(14, -1).trimEnd())).toEqual(words(long))
  expect(drawn().lines(1).join('')).not.toMatch(/[34]8;|\x1b\[[0;]*(3|4|9|10)\d/)
})
test('a card at the edge of the grid is cut, not broken', () => {
  const g = new Grid(20, 5); drawCard(g, -10, -3, { card: card(), look: lookOf('a'), now: NOW, beat: 0, selected: false, still: false }); drawCard(g, 15, 2, { card: card(), look: lookOf('a'), now: NOW, beat: 0, selected: false, still: false })
  expect(g.plain().map(stringWidth)).toEqual(Array(5).fill(20))
})

describe('a row', () => {
  test('says the same as a card in one line', () => {
    expect(row()).toMatchInlineSnapshot(`"  my-bug-finder           ► Working     50%  Running tests                   210k   9m 40s"`)
    expect(row(long, 90, true)).toMatchInlineSnapshot(`"> my-bug-finder           ▲ Long step   50%  Bash, 12 min                    210k   9m 40s"`)
    expect(row({ progress: null })).toMatchInlineSnapshot(`"  my-bug-finder           ► Working          Running tests                   210k   9m 40s"`)
  })
  test('columns stand below each other whatever they hold', () => {
    const rows = [row(), row({ agentType: '中文'.repeat(20), activity: 'x'.repeat(99) }), row({ ...long, progress: null }), row(finished({ startedAt: NOW - 86_000_000 }))]
    expect(rows.every((r) => r.endsWith(r.trimEnd().slice(-2)))).toBe(true); expect(rows.map(stringWidth)).toEqual(Array(4).fill(90))
    expect(new Set(rows.map((r) => stringWidth(r.slice(0, r.search(/[►▲✓]/))))).size).toBe(1)
  })
  test('a narrow one leaves out the activity, then the tokens', () => {
    expect(row({}, 60)).not.toContain('Running'); expect(row({}, 60)).toContain('210k'); expect(row({}, 40)).not.toContain('210k')
    for (const part of ['my-bug-', '► Working', '50%', '9m 40s']) expect(row({}, 40)).toContain(part)
    for (let width = 0; width < 45; width++) expect(stringWidth(row({}, width))).toBe(width)
  })
  test('names get the room first, and the activity what is left', () => {
    const name = 'a-rather-long-agent-name', at = (width: number, longest: number) => row({ agentType: name }, width, false, longest)
    expect(at(80, name.length)).toContain(`${name}  ► Working`); expect(at(80, name.length)).toContain('Running tests')
    // Short names leave more to the activity, and a very long one leaves it something.
    expect(row({ activity: 'y'.repeat(99) }, 80, false, 13)).toContain('y'.repeat(26)); expect(row({ agentType: 'x'.repeat(99), activity: 'y'.repeat(99) }, 80, false, 99)).toContain('y'.repeat(11))
  })
  test('stays within its width', () => {
    const g = new Grid(100, 1); g.text(60, 0, 'untouched'); drawRow(g, 0, 0, 60, { card: card({ agentType: 'x'.repeat(200) }), now: NOW, selected: false, longest: 200 }); expect(g.plain()[0]!.slice(60, 69)).toBe('untouched')
  })
})

test('works without a page: no screens, no React and no styles come with it', async () => {
  const { metafile } = await build({ entryPoints: ['cards', 'grid'].map((f) => join(import.meta.dirname, `../src/${f}.ts`)), outdir: 'nowhere', bundle: true, platform: 'node', format: 'esm', write: false, metafile: true, logLevel: 'silent', alias: { '@subherd/engine/browser': join(import.meta.dirname, '../../engine/src/browser.ts') } })
  const files = Object.keys(metafile.inputs); expect(files.length).toBeGreaterThan(5)
  expect(files.filter((f) => /\.(tsx|css)$/.test(f))).toEqual([])
  const packages = files.filter((f) => f.includes('node_modules/')).map((f) => f.split('node_modules/').at(-1)!.split('/')[0]); expect([...new Set(packages)].sort()).toEqual(['ansi-regex', 'get-east-asian-width', 'string-width', 'strip-ansi'])
})
