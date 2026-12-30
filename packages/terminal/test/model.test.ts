import { describe, expect, test } from 'vitest'
import { DEFAULT_SETTINGS, type Board, type Card } from '@subherd/engine/browser'
import { board, card, details, feedback, finished, NOW, roundDetails } from '../../ui/test/made-up.js'
import { draw } from '../src/draw.js'
import type { Grid } from '../src/grid.js'
import { click, press, startModel, update, withDetails, type Action, type Key, type Model } from '../src/model.js'

const agents = (n: number, over: Partial<Card> = {}) => Array.from({ length: n }, (_, i) => card({ id: `r${i + 1}`, agentType: `agent-${i + 1}`, ...over }))
const model = (b: Board | undefined, width = 120, height = 40): Model => update(startModel({ width, height }), { board: b })
const shop = (n: number, over: Parameters<typeof board>[1] = {}) => board([{ name: 'shop', running: agents(n) }], over)
/** Presses keys one after the other. */
function keys(start: Model, ...all: Key[]): { model: Model; actions: Action[] } {
  const actions: Action[] = []
  let now = start
  for (const key of all) { const { model: next, action } = press(now, key); now = next; if (action) actions.push(action) }
  return { model: now, actions }
}
const at = (m: Model, ...all: Key[]) => keys(m, ...all).model.selected
const screen = (m: Model, mouse = false) => draw(m, NOW, 0, true, mouse).plain()
/** A click on what this picture shows there, which can be older than the model. */
const clickIn = (picture: Grid, m: Model, x: number, y: number): ReturnType<typeof press> => { const target = picture.targetAt(x, y); return target ? click(m, target) : { model: m } }
const clickAt = (m: Model, x: number, y: number, drawn = m) => clickIn(draw(drawn, NOW, 0, true, true), m, x, y)
function clickOn(m: Model, part: string, after = 0, drawn = m) {
  const lines = screen(drawn, true), y = lines.findIndex((l) => l.includes(part)); expect(y, part).toBeGreaterThanOrEqual(0)
  return clickAt(m, lines[y]!.indexOf(part) + after, y, drawn)
}
const text = (m: Model) => screen(m).join('\n')
const lastLine = (m: Model) => screen(m).at(-1)!.trimEnd()
const FOLD = 'finished:/work/shop'

describe('moving between cards', () => {
  // Two columns, with the feedback beside them.
  const five = model(shop(5))
  test('starts with the first', () => expect(five.selected).toBe('r1'))
  test('goes by rows and columns', () => {
    expect([at(five, 'right'), at(five, 'down'), at(five, 'right', 'down'), at(five, 'right', 'down', 'left'), at(five, 'down', 'down', 'up')]).toEqual(['r2', 'r3', 'r4', 'r3', 'r3'])
  })
  test('stops at the edges', () => {
    expect([at(five, 'left'), at(five, 'up'), at(five, 'right', 'right'), at(five, 'down', 'down', 'down'), at(five, 'down', 'left')]).toEqual(['r1', 'r1', 'r2', 'r5', 'r3'])
  })
  test('takes the nearest card in a shorter row', () => expect(at(five, 'right', 'down', 'down')).toBe('r5'))
  test('Home and End', () => expect([at(five, 'end'), at(five, 'end', 'home')]).toEqual(['r5', 'r1']))
  test('from one project to the next, over the line of finished runs', () => {
    const two = model(board([{ name: 'shop', running: agents(1), finished: [finished({ id: 'f1' })] }, { name: 'site', running: [card({ id: 's1' })] }]))
    expect([at(two, 'down'), at(two, 'down', 'down'), at(two, 'down', 'down', 'up')]).toEqual([FOLD, 's1', FOLD])
  })
  test('rows go up and down, and a page at a time', () => {
    const many = model(shop(60), 80, 24)
    expect([at(many, 'down'), at(many, 'right'), at(many, 'left')]).toEqual(['r2', 'r1', 'r1'])
    const page = Number(at(many, 'pagedown')!.slice(1)); expect(page).toBeGreaterThan(10); expect(page).toBeLessThan(23)
    expect([at(many, 'pagedown', 'pageup'), at(many, 'end', 'pagedown')]).toEqual(['r1', 'r60'])
  })
  test('nothing happens without agents', () => {
    const none = model(board([]))
    for (const key of ['up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown', 'enter', 'escape', 'u', 'd', 'x', 'z', 'o'] as Key[]) expect(press(none, key)).toEqual({ model: none })
    expect(press(startModel({ width: 80, height: 24 }), 'down').action).toBeUndefined()
  })
})

describe('the selection', () => {
  test('stays on the same run when others start or end', () => {
    const m = keys(model(shop(5)), 'down').model
    expect(update(m, { board: board([{ name: 'new', running: agents(1, { id: 'n1' }) }, { name: 'shop', running: agents(5).slice(1) }]) }).selected).toBe('r3')
  })
  test('goes to the nearest when its run disappears', () => {
    const m = keys(model(shop(5)), 'down').model, without = (...gone: string[]) => board([{ name: 'shop', running: agents(5).filter((c) => !gone.includes(c.id)) }])
    expect(update(m, { board: without('r3') }).selected).toBe('r4')
    expect(update(m, { board: without('r3', 'r4', 'r5') }).selected).toBe('r2')
    expect(update(m, { board: board([]) }).selected).toBeUndefined()
  })
  test('goes along into the open list of finished runs', () => {
    const start = model(board([{ name: 'shop', running: agents(2), finished: [finished({ id: 'f1' })] }]))
    const later = board([{ name: 'shop', running: agents(1), finished: [finished({ id: 'r2' }), finished({ id: 'f1' })] }])
    expect(update(keys(start, 'end', 'enter', 'up', 'right').model, { board: later }).selected).toBe('r2')
    expect(update(keys(start, 'right').model, { board: later }).selected).toBe(FOLD)
  })
  test('leaves a built-in agent that gets hidden', () => {
    const m = keys(model(board([{ name: 'shop', running: [card({ id: 'b', isBuiltIn: true }), card({ id: 'c' })] }])), 'home').model
    expect([m.selected, update(m, { settings: { ...DEFAULT_SETTINGS, hideBuiltIn: true } }).selected]).toEqual(['b', 'c'])
  })
  test('is still there after the details, also when it disappeared meanwhile', () => {
    const inside = keys(model(shop(3)), 'right', 'enter').model
    expect(press(inside, 'escape').model).toMatchObject({ place: 'cards', selected: 'r2' })
    const later = update(inside, { board: board([{ name: 'shop', running: [agents(3)[0]!, agents(3)[2]!] }]) })
    expect(later).toMatchObject({ place: 'details', selected: 'r2' }); expect(press(later, 'escape').model.selected).toBe('r3')
  })
})

describe('the first line in view follows the length of the list', () => {
  const names = (m: Model) => screen(m).flatMap((l) => l.match(/(?:agent|old)-\d+(?= )/g) ?? [])
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `agent-${from + i}`)
  const end = keys(model(shop(60), 80, 24), 'end').model
  test('when the list gets shorter', () => {
    const m = update(end, { board: board([{ name: 'shop', running: agents(60).slice(50) }]) })
    expect(names(m)).toEqual(range(51, 60)); expect(m).toMatchObject({ selected: 'r60', scroll: 0 })
  })
  test('when it gets shorter but still does not fit', () => {
    const m = update(end, { board: board([{ name: 'shop', running: agents(60).slice(20) }]) }); expect(names(m)).toEqual(range(40, 60))
  })
  test('when the window gets taller', () => expect(names(update(end, { size: { width: 80, height: 66 } }))).toEqual(range(1, 60)))
  test('when rows turn into cards', () => {
    const m = update(end, { board: board([{ name: 'shop', running: agents(60).slice(56) }]) }), lines = screen(m)
    expect(names(m)).toEqual(range(57, 60)); expect(lines[2]).toMatch(/^shop/); expect(lines.join('').match(/[╭╔]/g)).toHaveLength(4)
  })
  test('when an open list of finished runs gets shorter', () => {
    const b = (n: number) => board([{ name: 'shop', running: agents(2), finished: Array.from({ length: n }, (_, i) => finished({ id: `f${i + 1}`, agentType: `old-${i + 1}` })) }])
    const m = keys(model(b(40), 80, 24), 'end', 'enter', 'end').model; expect(m.selected).toBe('f40')
    expect(names(update(m, { board: b(3) }))).toEqual(['agent-1', 'agent-2', 'old-1', 'old-2', 'old-3'])
  })
  test('in the feedback, also beside the cards', () => {
    const b = (n: number) => shop(1, { feedback: Array.from({ length: n }, (_, i) => feedback({ id: `i${i + 1}`, agentType: `old-${i + 1}` })) })
    for (const width of [80, 120]) { const m = keys(model(b(30), width, 24), 'f', 'end').model; expect(names(update(m, { board: b(2) })).filter((n) => n.startsWith('old'))).toEqual(['old-1', 'old-2']) }
  })
  test('on the cards beside the feedback', () => {
    const m = keys(model(shop(60), 120, 24), 'end', 'f').model
    expect(names(update(m, { board: board([{ name: 'shop', running: agents(60).slice(50) }]) }))).toEqual(range(51, 60))
  })
  test('in the details', () => {
    const long = (n: number) => details({ rounds: [roundDetails({ result: Array.from({ length: n }, (_, i) => `line ${i + 1}.`).join('\n') })] })
    const m = keys({ ...keys(model(shop(1), 80, 24), 'enter').model, details: long(200) }, 'end').model, lastInView = (x: Model) => screen(x).at(-2)!.trim() || screen(x).at(-3)!.trim()
    const less = withDetails(m, long(30)); expect(lastInView(less)).toBe(lastInView(m)); expect(less.scroll).toBeLessThan(m.scroll)
    expect(screen(less)).toEqual(screen(keys(less, 'end').model)); expect(press(less, 'up').model.scroll).toBe(less.scroll - 1)
    expect(text(update(less, { size: { width: 80, height: 200 } }))).toContain('Check the checkout')
  })
})

describe('Enter and Escape', () => {
  test('open and close the details', () => {
    const { model: m, actions } = keys(model(shop(2)), 'right', 'enter')
    expect(actions).toEqual([{ do: 'details', runId: 'r2', find: [] }]); expect(m).toMatchObject({ place: 'details', selected: 'r2', scroll: 0 }); expect(m.details).toBeUndefined()
    const back = press({ ...m, details: details() }, 'escape'); expect(back.action).toBeUndefined(); expect(back.model.place).toBe('cards'); expect(back.model.details).toBeUndefined()
  })
  test('open and close a list of finished runs', () => {
    const start = model(board([{ name: 'shop', finished: [finished({ id: 'f1' }), finished({ id: 'f2' })] }]))
    expect(start.selected).toBe(FOLD)
    const open = keys(start, 'enter'); expect(open.actions).toEqual([]); expect(open.model).toMatchObject({ openProjects: ['/work/shop'], selected: FOLD })
    expect(at(open.model, 'down', 'down')).toBe('f2'); expect(press(open.model, 'enter').model.openProjects).toEqual([])
  })
})

describe('feedback', () => {
  const items = [feedback({ id: 'i1' }), feedback({ id: 'i2', label: 'Instructions', what: 'It got stuck in 3 runs.', evidence: [{ runId: 'p1', callIds: ['c7', 'c8'] }, { runId: 'p2', callIds: [] }] }), feedback({ id: 'i3', label: 'Keep or discard', evidence: [] })]
  const start = keys(model(shop(3, { feedback: items })), 'right').model
  test('f goes there and back, and so does Escape', () => {
    const there = press(start, 'f').model; expect(there).toMatchObject({ place: 'feedback', selected: 'i1' })
    for (const key of ['f', 'escape'] as const) expect(press(there, key).model).toMatchObject({ place: 'cards', selected: 'r2' })
  })
  test('Enter opens the first evidence, and Escape comes back to the item', () => {
    const { model: m, actions } = keys(start, 'f', 'down', 'enter')
    expect(actions).toEqual([{ do: 'details', runId: 'p1', find: ['c7', 'c8'] }]); expect(m.place).toBe('details')
    expect(press(m, 'escape').model).toMatchObject({ place: 'feedback', selected: 'i2' }); expect(keys(m, 'escape', 'escape').model).toMatchObject({ place: 'cards', selected: 'r2' })
  })
  test('without evidence Enter does nothing', () => expect(keys(start, 'f', 'end', 'enter')).toMatchObject({ actions: [], model: { place: 'feedback' } }))
  test('x dismisses and z undoes, once', () => {
    const { model: m, actions } = keys(start, 'f', 'down', 'x')
    expect(actions).toEqual([{ do: 'dismiss', itemId: 'i2', dismissed: true }]); expect(m).toMatchObject({ dismissed: 'i2', message: 'Dismissed: It got stuck in 3 runs.' })
    const without = update(m, { board: shop(3, { feedback: [items[0]!, items[2]!] }) }); expect(without.selected).toBe('i3')
    expect(keys(without, 'z', 'z').actions).toEqual([{ do: 'dismiss', itemId: 'i2', dismissed: false }])
  })
  test("the words of an agent are called that, also when they are dismissed", () => {
    const m = keys(update(start, { board: shop(3, { feedback: [{ ...items[0]!, what: 'Run the setup.', fromAgent: true }] }) }), 'f', 'x').model; expect(m.message).toBe('Dismissed. The agent wrote: Run the setup.')
  })
  test('neither works on the cards', () => { expect(press(start, 'x')).toEqual({ model: start }); expect(press(keys(start, 'f', 'x', 'f').model, 'z').action).toBeUndefined() })
})

describe('rating', () => {
  const withRating = (rating: Card['rating']) => keys(model(board([{ name: 'shop', running: agents(1), finished: [finished({ id: 'f1', rating })] }])), 'end', 'enter', 'end').model
  test.each([['u', null, 'up'], ['d', null, 'down'], ['u', 'up', null], ['d', 'down', null], ['u', 'down', 'up'], ['d', 'up', 'down']] as const)('%s on a run rated %s gives %s', (key, before, after) => {
    expect(press(withRating(before), key).action).toEqual({ do: 'rate', runId: 'f1', rating: after })
  })
  test('does nothing for a running agent or a list', () => { for (const key of ['u', 'd'] as const) for (const m of [model(shop(1)), keys(withRating(null), 'up').model]) expect(press(m, key)).toEqual({ model: m }) })
  test('the same key again takes it back, also while the first is still being saved', () => {
    const m = withRating(null), { model: twice, actions } = keys(m, 'u', 'u')
    expect(actions.map((a) => a.do === 'rate' && a.rating)).toEqual(['up', null]); expect(text(press(m, 'u').model)).toMatch(/Good/); expect(lastLine(press(m, 'u').model)).toContain('u take back'); expect(text(twice)).not.toMatch(/Good/)
    const inside = { ...keys(m, 'enter').model, details: details({ id: 'f1', status: 'finished' as const }) }
    expect(keys(inside, 'd', 'd').actions.map((a) => a.do === 'rate' && a.rating)).toEqual(['down', null]); expect(text(press(inside, 'd').model)).toContain('Rated poor')
  })
  test('works in the details of a finished run', () => {
    const inside = (over: Parameters<typeof details>[0]) => ({ ...keys(withRating(null), 'enter').model, details: details({ id: 'f1', ...over }) })
    expect(press(inside({ status: 'finished' }), 'u').action).toEqual({ do: 'rate', runId: 'f1', rating: 'up' }); expect(press(inside({ status: 'finished', rating: 'up' }), 'u').action).toEqual({ do: 'rate', runId: 'f1', rating: null })
    expect(press(inside({ status: 'working' }), 'u').action).toBeUndefined()
  })
})

test('q quits from everywhere, also from a window that is too small', () => {
  const start = model(shop(2, { feedback: [feedback()] }))
  for (const m of [start, press(start, 'f').model, press(start, 'enter').model, update(start, { size: { width: 10, height: 3 } })]) expect(press(m, 'q').action).toEqual({ do: 'quit' })
})
test('in a window that is too small nothing happens unseen', () => { const m = update(model(shop(2)), { size: { width: 39, height: 40 } }); for (const key of ['down', 'enter', 'f', 'o'] as const) expect(press(m, key)).toEqual({ model: m }) })

describe('the main screen', () => {
  test('12 running agents fit without scrolling at 120 x 40, with the feedback on the right', () => {
    const lines = screen(model(shop(12, { feedback: [feedback({ agentType: 'the-one-with-advice' })] })))
    for (let i = 1; i <= 12; i++) expect(lines.filter((l) => l.slice(0, 77).includes(`agent-${i} `)), `${i}`).toHaveLength(1)
    const right = lines.map((l) => l.slice(77)).join('\n'); for (const part of ['Feedback', 'This run', 'the-one-with-advice']) expect(right).toContain(part)
    expect(lines).toHaveLength(40)
  })
  test('8 of them as cards', () => { const t = text(model(shop(8))); expect(t.match(/╭/g)).toHaveLength(7); expect(t.match(/╔/g)).toHaveLength(1) })
  test('at 80 x 24 two columns of cards, or rows when they do not all fit', () => {
    const four = screen(model(shop(4), 80, 24)); expect(four.find((l) => l.includes('agent-1 '))).toContain('agent-2 '); expect(four.join('')).toContain('Feedback'.toLowerCase())
    const five = text(model(shop(5), 80, 24)); expect(five).not.toContain('╭'); for (let i = 1; i <= 5; i++) expect(five).toContain(`agent-${i} `)
  })
  test('a wider window has more columns', () => expect(screen(model(shop(3), 160, 40)).find((l) => l.includes('agent-1 '))).toMatch(/agent-1 .*agent-2 .*agent-3 /))
  test.each([[39, 40], [120, 11], [1, 1], [0, 0]])('at %i x %i it asks for a larger window', (width, height) => {
    const lines = screen(model(shop(3), width, height)); expect(lines).toHaveLength(height)
    if (width > 30) expect(lines.join('').trim()).toBe('Make this window larger.')
  })
  test('the smallest window shows an agent and its keys', () => { const t = text(model(shop(1), 40, 12)); for (const part of ['Running 1', 'agent-1', 'q quit']) expect(t).toContain(part) })
  test('at 80 x 24 names are shown in full where there is room', () => {
    const typical = ['my-feature-builder', 'headline-and-ad-writer', 'open-port-finder', 'screen-painter', 'my-bug-finder'].map((agentType, i) => card({ id: `r${i}`, agentType, activity: 'Reading README.md' }))
    const running = board([{ name: 'shop', running: typical }]), both = board([{ name: 'shop', running: typical, finished: [finished({ id: 'f1', agentType: 'old-one', rating: 'up' })] }])
    const rows = screen(model(running, 80, 24)).filter((l) => l.includes('Working')); expect(rows).toHaveLength(5)
    for (const { agentType } of typical) expect(rows.join('\n')).toContain(`${agentType} `)
    for (const row of rows) { expect(row).toHaveLength(80); expect(row).toMatch(/Reading README\.md .*9m 40s$/) }
    // With finished runs in the list there has to be room for their ratings.
    const open = screen(keys(model(both, 80, 24), 'end', 'enter').model); for (const { agentType } of typical) expect(open.join('\n')).toContain(`${agentType} `); expect(open.find((l) => l.includes('old-one'))).toMatch(/9m 40s {2}Good/)
  })
  test('scrolling keeps the selection in view', () => {
    let m = model(shop(60), 80, 24); const seen = () => screen(m).some((l) => l.startsWith(`> agent-${m.selected!.slice(1)} `))
    for (const key of [...Array<Key>(59).fill('down'), ...Array<Key>(59).fill('up'), 'end', 'home', 'pagedown', 'pageup'] as Key[]) { m = press(m, key).model; expect(seen(), m.selected).toBe(true) }
    expect(text(m)).toContain('shop'); m = press(m, 'end').model; m = update(m, { size: { width: 60, height: 14 } }); expect(seen()).toBe(true)
    m = update(m, { board: board([{ name: 'early', running: agents(30, {}).map((c) => ({ ...c, id: `x${c.id}` })) }, { name: 'shop', running: agents(60) }]) }); expect(seen()).toBe(true)
  })
  test('what is scrolled away does not cover the header or the keys', () => {
    const many = board([{ name: 'shop', running: agents(2), finished: Array.from({ length: 12 }, (_, i) => finished({ id: `f${i}`, agentType: `old-${i}` })) }])
    const m = keys(model(many, 80, 24), 'end', 'enter', 'end').model, lines = screen(m)
    expect(lines[0]).toMatch(/^Running 2 {3}Today/); expect(lines[1]!.trim()).toBe(''); expect(lines.join('\n')).toContain('> old-11'); expect(lines.at(-1)).toContain('q quit')
  })
  test('the header has the numbers of today', () => {
    expect(screen(model(shop(4)))[0]!.trimEnd()).toBe('Running 4   Today at least 1.2M tokens')
    expect(screen(startModel({ width: 80, height: 24 }))[0]!.trimEnd()).toBe('Running 0')
  })
  test('the header counts the shown agents, and says how many are hidden in a quieter colour', () => {
    const m = update(model(board([{ name: 'shop', running: [...agents(2), card({ id: 'x', isBuiltIn: true })] }, { name: 'site', running: [card({ id: 'y', isBuiltIn: true })] }]), 80, 24), { settings: { ...DEFAULT_SETTINGS, hideBuiltIn: true } })
    expect(screen(m)[0]!.trimEnd()).toBe('Running 2, 2 hidden   Today at least 1.2M tokens'); const cells = draw(m, NOW, 0, true)['rows'][0]!; expect([0, 11, 22].map((x) => cells[x])).toEqual([{ kind: 'text', text: 'R', style: { bold: true } }, { kind: 'text', text: '2', style: { dim: true } }, { kind: 'text', text: 'T', style: {} }])
    for (let width = 40; width < 100; width++) expect(screen(update(m, { size: { width, height: 24 } }))[0]!.trimEnd()).toMatch(/^Running 2, 2 hidden( +Today at least 1\.2M tokens)?$/)
  })
  test('the header leaves out a part rather than half of it', () => {
    for (let width = 40; width < 90; width++) { const line = screen(model(shop(4), width))[0]!.trimEnd(); expect(line).not.toContain('…'); expect(line).toMatch(/^Running 4( +Today at least 1\.2M tokens)?$/) }
  })
  test('projects have their names, and finished runs are folded', () => {
    const m = model(board([{ name: 'shop', running: agents(1), finished: [finished({ id: 'f1', agentType: 'old-one' })], finishedCount: 14 }, { name: 'site', finished: [finished({ id: 'f2' })] }]))
    for (const part of ['shop', 'site', 'Finished (14)', 'Finished (1)']) expect(text(m)).toContain(part); expect(text(m)).not.toContain('old-one')
    const open = text(keys(m, 'down', 'enter').model); expect(open).toContain('old-one'); expect(open).toContain('13 more in the desktop app or VS Code')
  })
  test('a finished run shows its rating in words', () => {
    const rated = (rating: Card['rating']) => text(keys(model(board([{ name: 'shop', finished: [finished({ id: 'f1', rating })] }])), 'enter').model)
    expect(rated('up')).toMatch(/9m 40s +Good/); expect(rated('down')).toMatch(/9m 40s +Poor/); expect(rated(null)).not.toMatch(/Good|Poor/)
  })
  test('also one that works again, without any finished run in the list', () => {
    const rows = screen(model(board([{ name: 'shop', running: [...agents(5), card({ id: 'again', agentType: 'again', rating: 'up' })] }]), 80, 24))
    expect(rows.find((l) => l.includes('again'))).toMatch(/9m 40s {2}Good/); expect(rows.find((l) => l.includes('agent-1 '))).toMatch(/9m 40s {6}$/)
  })
  test('without agents it says how to get one', () => {
    for (const b of [board([]), board([{ name: 'shop', finished: [finished()] }])]) expect(text(model(b, 80, 24))).toContain('No subagents running. Start one in Claude Code and it appears here.')
    expect(text(model(undefined))).toContain('Reading your logs'); expect(text(model(shop(1)))).not.toContain('No subagents')
  })
  test('says so when only hidden built-in agents run', () => {
    const none = 'No subagents running', hidden = 'Only hidden built-in agents are running.', hide = (m: Model) => text(update(m, { settings: { ...DEFAULT_SETTINGS, hideBuiltIn: true } })), builtIn = card({ isBuiltIn: true })
    for (const [width, height] of [[40, 12], [80, 24], [120, 40]] as const) { const t = hide(model(board([{ name: 'shop', running: [builtIn] }]), width, height)); expect(t).toContain(hidden); expect(t).not.toContain(none); expect(t).toContain('Running 0, 1 hidden') }
    expect(hide(model(board([{ name: 'shop', running: [builtIn], finished: [finished({ id: 'f' })] }])))).toContain(hidden); expect(text(model(board([{ name: 'shop', running: [builtIn] }])))).not.toContain(hidden)
    for (const b of [board([]), board([{ name: 'shop', finished: [finished({ isBuiltIn: true })] }])]) { expect(hide(model(b))).toContain(none); expect(hide(model(b))).not.toContain(hidden) }
  })
  test('problems are shown', () => expect(text(model(shop(1, { problems: ["Session s1: can't read this log format"] })))).toContain("can't read this log format"))
  test('hidden built-in agents are left out', () => {
    const b = board([{ name: 'shop', running: [card({ id: 'b', agentType: 'Explore', isBuiltIn: true }), card({ id: 'c', agentType: 'mine' })], finished: [finished({ id: 'g', isBuiltIn: true }), finished({ id: 'h' })] }, { name: 'only-built-in', running: [card({ id: 'k', isBuiltIn: true })] }])
    const shown = text(model(b)), hidden = text(update(model(b), { settings: { ...DEFAULT_SETTINGS, hideBuiltIn: true } }))
    for (const part of ['Explore', 'only-built-in', 'Finished (2)']) { expect(shown).toContain(part); expect(hidden).not.toContain(part) }
    expect(hidden).toContain('mine'); expect(hidden).toContain('Finished (1)')
  })
  test('a chosen mascot is used', () => {
    const colours = (m: Model) => draw(m, NOW, 0, true).lines(24).join(''), m = model(board([{ name: 'shop', running: [card()] }]))
    expect(colours(m)).toContain('60;196;94'); const other = colours(update(m, { settings: { ...DEFAULT_SETTINGS, mascots: { 'my-bug-finder': { colour: 'teal' } } } })); expect(other).not.toContain('60;196;94'); expect(other).toContain('34;189;180')
  })
  test('only what may move does', () => {
    const m = model(board([{ name: 'shop', running: [card({ progress: null })] }])), at = (beat: number, still: boolean) => draw(m, NOW, beat, still).lines(24).join('\n')
    expect(at(1, false)).not.toBe(at(0, false)); expect(at(1, true)).toBe(at(0, true))
  })
})

describe('the offer of the add-on', () => {
  const without = shop(1, { offersAddon: true }), offer = 'For real percentages, about 250 more tokens per call to Claude: subherd addon'
  test('stands there until a checklist was seen or it was closed', () => {
    for (const width of [80, 120]) { const t = text(model(without, width, 24)); expect(t).toContain(offer); expect(t).toContain('o hides this') }
    expect(text(model(shop(1)))).not.toContain('real percentages'); expect(text(update(model(without), { settings: { ...DEFAULT_SETTINGS, addonOfferClosed: true } }))).not.toContain('real percentages')
    const narrow = text(model(without, 40, 20)); for (const word of offer.split(' ')) expect(narrow).toContain(word)
  })
  test.each([undefined, 'npx subherd'])('the command to type stays in one piece at every width, started as %s', (command) => {
    const offers = { ...board([]), offersAddon: true }
    for (let width = 40; width <= 120; width++) {
      const lines = screen({ ...model(offers, width, 24), command }).map((line) => line.trimEnd())
      expect(lines.filter((line) => line.includes(`${command ?? 'subherd'} addon`)), String(width)).toHaveLength(1); expect(Math.max(...lines.map((line) => line.length)), String(width)).toBeLessThanOrEqual(width)
      expect(lines.join(' ').replace(/ +/g, ' ')).toContain(`For real percentages, about 250 more tokens per call to Claude: ${command ?? 'subherd'} addon`)
    }
  })
  test('o closes it, and does nothing without it', () => { expect(press(model(without), 'o').action).toEqual({ do: 'close-offer' }); expect(press(model(shop(1)), 'o').action).toBeUndefined() })
  test('not in the details, nor in feedback that fills the window', () => {
    for (const m of [keys(model(without), 'enter').model, keys(model(without, 80, 24), 'f').model]) { expect(text(m)).not.toContain('real percentages'); expect(press(m, 'o').action).toBeUndefined() }
  })
})

describe('feedback on the screen', () => {
  const items = [feedback({ id: 'i1' }), feedback({ id: 'i2', label: 'Instructions', what: 'It got stuck in 3 runs.' }), feedback({ id: 'i3', label: 'Keep or discard', what: 'It scores 1.7 of 5 on average.' })]
  test('is grouped by its three labels', () => {
    for (const m of [model(shop(1, { feedback: items })), press(model(shop(1, { feedback: items }), 80, 30), 'f').model]) {
      const t = text(m); const places = ['This run', '"Run the tests" failed 3 times.', 'Instructions', 'It got stuck', 'Keep or discard', 'It scores 1.7'].map((part) => t.indexOf(part))
      expect(places).not.toContain(-1); expect(places).toEqual([...places].sort((a, b) => a - b))
    }
  })
  test('says so when there is nothing', () => { expect(text(model(shop(1)))).toContain('Nothing to improve right now.'); expect(text(press(model(shop(1), 80, 24), 'f').model)).toContain('Nothing to improve right now.') })
  test('the selection stays in view', () => {
    const many = Array.from({ length: 50 }, (_, i) => feedback({ id: `i${i}`, agentType: `agent-${i}` }))
    for (const width of [80, 120]) { let m = press(model(shop(1, { feedback: many }), width, 24), 'f').model; for (const key of [...Array<Key>(49).fill('down'), 'home', 'end', 'pageup'] as Key[]) { m = press(m, key).model; expect(text(m)).toContain(`> agent-${m.selected!.slice(1)} `) } }
  })
})

describe('the last line', () => {
  const b = board([{ name: 'shop', running: agents(2), finished: [finished({ id: 'f1', rating: 'up' })] }], { feedback: [feedback(), feedback({ id: 'i2', evidence: [] })] })
  test('names the keys that work now', () => {
    const start = model(b), row = keys(start, 'end', 'enter', 'end').model
    expect(lastLine(start)).toBe('Arrows move  Enter details  f feedback (2)  q quit')
    expect(lastLine(keys(start, 'end').model)).toBe('Arrows move  Enter open  f feedback (2)  q quit'); expect(lastLine(press(row, 'up').model)).toContain('Enter close')
    expect(lastLine(row)).toBe('Arrows move  Enter details  f feedback (2)  u take back  d poor  q quit')
    expect(lastLine(press(start, 'f').model)).toBe('Arrows move  Enter evidence  x dismiss  Esc back  q quit')
    expect(lastLine(keys(start, 'f', 'end', 'x').model)).toBe('Arrows move  x dismiss  z undo  Esc back  q quit')
    expect(lastLine(press(start, 'enter').model)).toBe('Esc back  q quit')
    expect(lastLine({ ...press(row, 'enter').model, details: details({ status: 'finished' }) })).toBe('Arrows scroll  PgUp PgDn page  u good  d poor  Esc back  q quit')
    expect(lastLine({ ...press(start, 'enter').model, details: details({ rounds: [roundDetails({ result: 'x\n'.repeat(99) })] }) })).toBe('Arrows scroll  PgUp PgDn page  Esc back  q quit')
    expect(lastLine(model(board([])))).toBe('f feedback  q quit'); expect(lastLine(model(undefined))).toBe('q quit')
  })
  test('all of them also in a narrow window, on two lines', () => {
    const row = keys(model(b, 40, 14), 'end', 'enter', 'end').model
    const hints = screen(row).slice(-2).join('  '); for (const part of ['Arrows move', 'Enter details', 'f feedback (2)', 'u take back', 'd poor', 'q quit']) expect(hints).toContain(part)
  })
})

test('a message stays until the next key', () => {
  const m = { ...model(shop(2)), message: 'Could not save that change.' }
  expect(text(m)).toContain('Could not save that change.'); expect(text(press(m, 'down').model)).not.toContain('Could not save')
})

describe('a click', () => {
  const items = [feedback({ id: 'i1', agentType: 'first-item' }), feedback({ id: 'i2', agentType: 'second-item', label: 'Instructions', evidence: [{ runId: 'p1', callIds: ['c7'] }] }), feedback({ id: 'i3', agentType: 'third-item', label: 'Keep or discard', evidence: [] })]
  const both = board([{ name: 'shop', running: agents(3), finished: [finished({ id: 'f1', agentType: 'old-1' }), finished({ id: 'f2', agentType: 'old-2' })] }], { feedback: items })
  /** Every place on the screen where a click changes something or has to be answered, with what it gives. */
  function places(m: Model): Map<string, ReturnType<typeof press>> {
    const found = new Map<string, ReturnType<typeof press>>(), picture = draw(m, NOW, 0, true, true)
    for (let y = 0; y < m.size.height; y++) for (let x = 0; x < m.size.width; x++) { const result = clickIn(picture, m, x, y); if (result.model !== m || result.action) found.set(`${x} ${y}`, result) }
    return found
  }

  test('anywhere on a card opens it, like choosing it and pressing Enter', () => {
    const m = model(shop(5)), all = places(m), expected = [['r1', 0, 3], ['r2', 39, 3], ['r3', 0, 11], ['r4', 39, 11], ['r5', 0, 19]] as const
    const byKeys = [keys(m, 'enter'), keys(m, 'right', 'enter'), keys(m, 'down', 'enter'), keys(m, 'right', 'down', 'enter'), keys(m, 'down', 'down', 'enter')]
    expected.forEach(([id, left, top], i) => {
      expect(screen(m)[top]![left], id).toMatch(/[╭╔]/)
      for (let y = top; y < top + 8; y++) for (let x = left; x < left + 38; x++) { const { model: after, action } = all.get(`${x} ${y}`)!; expect(action).toEqual({ do: 'details', runId: id, find: [] }); if (x === left) expect(after).toEqual(byKeys[i]!.model); all.delete(`${x} ${y}`) }
    })
    // Between the cards, beside them, in the header and in the empty part there is nothing.
    expect([...all.keys()].filter((place) => Number(place.split(' ')[1]) < 39)).toEqual([])
  })
  test('on a row opens it, over its whole width, also when the list is scrolled', () => {
    for (const m of [model(shop(60), 80, 24), keys(model(shop(60), 80, 24), 'end').model, keys(model(shop(60), 80, 24), 'pagedown', 'pagedown').model]) {
      const lines = screen(m); let rows = 0
      lines.forEach((line, y) => {
        const id = /^[> ] agent-(\d+) /.exec(line)?.[1]; if (id) rows++
        for (const x of [0, 40, 79]) { const { action } = clickAt(m, x, y); if (y < 23) expect(action, line).toEqual(id ? { do: 'details', runId: `r${id}`, find: [] } : undefined) }
      })
      expect(rows).toBeGreaterThan(15); expect(clickAt(m, 5, 0)).toEqual({ model: m }); expect(clickAt(m, 5, 1)).toEqual({ model: m })
    }
  })
  test('Escape comes back to what was clicked', () => { const m = clickOn(model(shop(5)), 'agent-4').model; expect(press(m, 'escape').model).toMatchObject({ place: 'cards', selected: 'r4' }) })
  test('on a list of finished runs opens and closes it', () => {
    const start = model(both), open = clickOn(start, 'Finished (2)'); expect(open).toEqual({ model: keys(start, 'end', 'enter').model, action: undefined }); expect(open.model.openProjects).toEqual(['/work/shop'])
    expect(clickOn(open.model, 'old-2').action).toEqual({ do: 'details', runId: 'f2', find: [] }); expect(clickOn(open.model, 'Finished (2)').model.openProjects).toEqual([])
  })
  test('on a wide name counts columns, not letters', () => {
    const m = model(board([{ name: 'shop', running: [card({ id: 'w', agentType: '翻译助手翻译', activity: '🦊🦊🦊' }), card({ id: 'x' })] }]))
    for (const y of [4, 5]) expect([37, 38, 39].map((x) => clickAt(m, x, y).action)).toEqual([{ do: 'details', runId: 'w', find: [] }, undefined, { do: 'details', runId: 'x', find: [] }])
  })
  test('on feedback chooses it and opens its evidence, beside the cards and alone', () => {
    for (const m of [model(both), press(model(both), 'f').model, press(model(both, 80, 30), 'f').model]) {
      const { model: inside, action } = clickOn(m, 'second-item'); expect(action).toEqual({ do: 'details', runId: 'p1', find: ['c7'] })
      const back = press(inside, 'escape').model; expect(back).toMatchObject({ place: 'feedback', selected: 'i2' }); expect(press(back, 'escape').model).toMatchObject({ place: 'cards', selected: 'r1' })
      const chosen = clickOn(m, 'third-item'); expect(chosen.action).toBeUndefined(); expect(chosen.model).toMatchObject({ place: 'feedback', selected: 'i3' }); expect(clickOn(m, 'Keep or discard')).toEqual({ model: m })
    }
  })
  test('on a card beside the feedback leaves the feedback', () => {
    const m = keys(model(both), 'f', 'down').model, { model: inside, action } = clickOn(m, 'agent-2'); expect(action).toEqual({ do: 'details', runId: 'r2', find: [] })
    const back = press(inside, 'escape').model; expect(back).toMatchObject({ place: 'cards', selected: 'r2' }); expect(back.back).toBeUndefined()
  })
  test('in scrolled feedback hits what is shown there', () => {
    const many = Array.from({ length: 30 }, (_, i) => feedback({ id: `i${i}`, agentType: `item-${i}`, evidence: [{ runId: `p${i}`, callIds: [] }] }))
    for (const width of [80, 120]) { const m = keys(model(shop(1, { feedback: many }), width, 24), 'f', 'end', 'pageup').model; const shown = text(m).match(/item-\d+/g)!; expect(shown.length).toBeGreaterThan(3); expect(shown).not.toContain('item-0'); for (const name of shown) expect(clickOn(m, `${name} `).action).toMatchObject({ runId: `p${name.slice(5)}` }); for (let x = 0; x < width; x++) expect(clickAt(m, x, -1)).toEqual({ model: m }) }
  })
  test('on nothing changes nothing, not even a message', () => {
    const m = { ...model(both), message: 'Could not save that change.' }
    for (const [x, y] of [[0, 0], [3, 1], [80, 1], [0, 2], [38, 5], [77, 5], [70, 30], [5, 38], [119, 39], [500, 500]] as const) expect(clickAt(m, x, y), `${x} ${y}`).toEqual({ model: m }); expect(clickAt(m, 0, 2).model).toBe(m)
    expect(clickOn(m, 'agent-1').model.message).toBeUndefined()
    const inside = { ...press(m, 'enter').model, details: details() }; for (let y = 0; y < 39; y++) expect(clickAt(inside, 5, y)).toEqual({ model: inside })
    const small = update(m, { size: { width: 30, height: 9 } }); expect(places(small).size).toBe(0)
  })

  describe('on a hint', () => {
    const row = keys(model(both), 'end', 'enter', 'end').model
    test('acts as its key', () => {
      expect(clickOn(row, 'u good').action).toEqual({ do: 'rate', runId: 'f2', rating: 'up' }); expect(clickOn(row, 'd poor', 5)).toEqual(press(row, 'd')); expect(clickOn(row, 'q quit').action).toEqual({ do: 'quit' })
      expect(clickOn(row, 'Enter details')).toEqual(press(row, 'enter')); expect(clickOn(row, 'f feedback (3)', 13)).toEqual(press(row, 'f'))
      const there = press(row, 'f').model; expect(clickOn(there, 'x dismiss')).toEqual(press(there, 'x')); expect(clickOn(there, 'Esc back')).toEqual(press(there, 'escape')); expect(clickOn(there, 'Enter evidence')).toEqual(press(there, 'enter'))
      const gone = press(there, 'x').model; expect(clickOn(gone, 'z undo')).toEqual(press(gone, 'z'))
      const inside = { ...press(row, 'enter').model, details: details({ id: 'f2', status: 'finished' }) }; expect(clickOn(inside, 'Esc back')).toEqual(press(inside, 'escape')); expect(clickOn(inside, 'u good')).toEqual(press(inside, 'u'))
    })
    test('of two keys only on one of them, and never on the arrows or between hints', () => {
      const inside = { ...press(row, 'enter').model, details: details({ status: 'finished', rounds: [roundDetails({ result: 'x\n'.repeat(99) })] }) }
      expect(clickOn(inside, 'PgDn')).toEqual(press(inside, 'pagedown')); const down = press(inside, 'pagedown').model; expect(clickOn(down, 'PgUp', 3)).toEqual(press(down, 'pageup'))
      for (const [part, after] of [['PgUp', 4], ['PgDn', 4], ['PgDn', 6], ['Arrows', 0], ['Arrows', 8], ['Esc back', 8], ['Esc back', 9]] as const) expect(clickOn(inside, part, after), `${part} ${after}`).toEqual({ model: inside })
      expect(clickOn(row, 'Arrows move')).toEqual({ model: row })
    })
    test('also on two lines, and on the offer', () => {
      const narrow = keys(model(both, 40, 14), 'end', 'enter', 'end').model
      for (const [part, key] of [['Enter details', 'enter'], ['f feedback', 'f'], ['u good', 'u'], ['d poor', 'd'], ['q quit', 'q']] as const) expect(clickOn(narrow, part), part).toEqual(press(narrow, key))
      for (const width of [40, 80, 120]) { const m = model(shop(1, { offersAddon: true }), width, 24); expect(clickOn(m, 'o hides this').action).toEqual({ do: 'close-offer' }); expect(clickOn(m, 'For real')).toEqual({ model: m }) }
    })
  })

  describe('counts for what was on the screen', () => {
    const drawn = model(shop(5)), later = (running: Card[]) => update(drawn, { board: board([{ name: 'shop', running }]) })
    test('when cards moved meanwhile', () => { const m = later(agents(5).slice(1)); expect(clickOn(m, 'agent-3', 0, drawn).action).toMatchObject({ runId: 'r3' }); expect(press(clickOn(m, 'agent-3', 0, drawn).model, 'escape').model.selected).toBe('r3') })
    test('when the run is gone, and the way back still works', () => {
      const m = later(agents(2)), { model: inside, action } = clickOn(m, 'agent-5', 0, drawn); expect(action).toEqual({ do: 'details', runId: 'r5', find: [] }); expect(press(inside, 'escape').model.selected).toBe('r1')
    })
    test('when its list or its feedback is gone', () => {
      const before = model(both), empty = update(before, { board: board([]) }); expect(clickOn(empty, 'Finished (2)', 0, before)).toEqual({ model: empty }); expect(clickOn(empty, 'third-item', 0, before)).toEqual({ model: empty })
      expect(clickOn(empty, 'second-item', 0, before).action).toEqual({ do: 'details', runId: 'p1', find: ['c7'] })
    })
    test('when the user went somewhere else meanwhile', () => {
      const wide = model(both), inside = press(wide, 'enter').model, fromFeedback = keys(wide, 'f', 'down', 'enter').model
      for (const m of [inside, fromFeedback]) { expect(press(clickOn(m, 'agent-2', 0, wide).model, 'escape').model).toMatchObject({ place: 'cards', selected: 'r2', back: undefined }); expect(clickOn(m, 'third-item', 0, wide).model).toMatchObject({ place: 'feedback', selected: 'i3' }) }
    })
    test('a hint never acts on something else', () => {
      const m = keys(model(both), 'end', 'enter', 'up', 'down', 'down').model; expect(m.selected).toBe('f1')
      const other = update(m, { board: board([{ name: 'shop', running: agents(3), finished: [finished({ id: 'f2' })] }]) }); expect(other.selected).toBe('f2')
      expect(clickOn(other, 'd poor', 0, m)).toEqual({ model: other }); expect(clickOn(other, 'q quit', 0, m).action).toEqual({ do: 'quit' }); expect(clickOn(press(m, 'enter').model, 'd poor', 0, m).action).toBeUndefined()
    })
    test('not in a window that is too small by now', () => { const m = update(drawn, { size: { width: 30, height: 9 } }); expect(clickOn(m, 'agent-2', 0, drawn)).toEqual({ model: m }); expect(clickOn(m, 'Enter details', 0, drawn)).toEqual({ model: m }) })
  })

  test('the last line of the cards says that it works, where there is room for it', () => {
    const last = (m: Model, mouse = true) => screen(m, mouse).at(-1)!.trimEnd(), start = model(both)
    expect(last(start)).toBe('Arrows move  Enter details, or click  f feedback (3)  q quit'); expect(last(start, false)).toBe('Arrows move  Enter details  f feedback (3)  q quit'); expect(last(keys(start, 'end').model)).toContain('Enter open, or click')
    expect(last(press(start, 'enter').model)).toBe('Esc back  q quit'); expect(last(press(start, 'f').model)).toBe('Arrows move  Enter evidence  x dismiss  Esc back  q quit')
    // Everything that stood there without it still does.
    const row = keys(start, 'end', 'enter', 'end').model
    for (let width = 40; width <= 130; width++) for (const m of [start, row].map((x) => update(x, { size: { width, height: 24 } }))) {
      const [without, withIt] = [false, true].map((mouse) => screen(m, mouse).slice(-2).join('  ')); for (const part of ['Arrows move', 'Enter details', 'f feedback (3)', 'u good', 'd poor', 'q quit']) if (without!.includes(part)) expect(withIt, `${width}`).toContain(part)
    }
    expect(screen(update(row, { size: { width: 80, height: 24 } }), true).at(-1)).toContain('Enter details, or click')
  })
})

describe('an agent that has just finished, still among the running ones', () => {
  const done = { status: 'finished', over: true, progress: 100, activity: '100% complete', endedAt: NOW } as const
  const both = (over: Partial<Card>, settings = DEFAULT_SETTINGS, width = 80, height = 40) => update(model(board([{ name: 'shop', running: [card({ id: 'r1', agentType: 'first', ...over }), card({ id: 'r2', agentType: 'second', ...(settings.hideBuiltIn ? { isBuiltIn: true, status: 'quiet' as const } : {}) })] }]), width, height), { settings })
  test('says so, is not counted and can be opened, but not rated yet', () => {
    const m = keys(both(done), 'home').model; expect(m.selected).toBe('r1'); expect(text(m)).toContain('100% complete'); expect(text(m)).toContain('Running 1')
    for (const key of ['u', 'd'] as const) expect(press(m, key).action).toBeUndefined(); expect(lastLine(m)).not.toContain('u good'); expect(press(m, 'enter').model.place).toBe('details')
  })
  test('moves no column when the agents stand in rows', () => {
    const line = (m: Model) => screen(m).find((l) => l.includes('second')); const rows = both({}, DEFAULT_SETTINGS, 70, 14); expect(line(rows)).not.toContain('│'); expect(line(both(done, DEFAULT_SETTINGS, 70, 14))).toBe(line(rows))
  })
  test('a hidden one is not said to be running', () => {
    const hide = { ...DEFAULT_SETTINGS, hideBuiltIn: true }, only = (over: Partial<Card>) => text(update(model(board([{ name: 'shop', running: [card({ isBuiltIn: true, ...over })] }])), { settings: hide }))
    expect(only({})).toContain('Only hidden built-in agents are running.'); expect(only(done)).toContain('No subagents running.')
  })
})
