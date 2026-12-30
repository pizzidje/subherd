import stringWidth from 'string-width'
import { describe, expect, test } from 'vitest'
import type { RoundDetails, RunDetails } from '@subherd/engine/browser'
import { lessonIn } from '../../engine/src/checklist.js'
import { noteText } from '../../engine/src/details.js'
import { board, card, details, HOSTILE, NOW, roundDetails } from '../../ui/test/made-up.js'
import { draw } from '../src/draw.js'
import { press, startModel, update, withDetails, type Model } from '../src/model.js'

const opened = (run: RunDetails | null | undefined, width = 100, height = 200, find?: string[]): Model => {
  const start = press(update(startModel({ width, height }), { board: board([{ name: 'shop', running: [card()] }]) }), 'enter').model
  return run === undefined ? start : withDetails({ ...start, find }, run)
}
const lines = (m: Model) => draw(m, NOW, 0, true).plain().map((l) => l.trimEnd())
const text = (run: RunDetails | null | undefined) => lines(opened(run)).join('\n')
const round = (over: Partial<RoundDetails>) => details({ rounds: [roundDetails(over)] })

test('everything about the newest round', () => {
  const t = text(details({ nested: [{ id: 'n', agentType: 'helper', title: 'Look it up', status: 'finished' }] }))
  for (const part of [
    'my-bug-finder', 'Check the checkout', '► Working', '50%', '9m 40s', '3 tool calls', 'opus', 'Step 2 of 2: Write tests',
    'Steps', 'done   Read the brief', 'now    Write tests', 'Fix the cart total', 'Tokens, whole run', 'At least: Claude Code does not log every request.',
    'Agents it started', 'helper', '✓ Finished', 'Look it up', 'Errors', 'Tools', '2, 1 failed', 'Files changed', '/work/shop/cart.ts', 'Work', 'The total is wrong.', 'Run the cart tests  failed, 5s', 'Editing cart.ts  now',
  ]) expect(t).toContain(part)
  for (const [name, value] of [['Input', '1k'], ['Output', '20k'], ['Cache read', '300k'], ['Cache write', '5k']]) expect(t).toMatch(new RegExp(`${name} +${value}`))
})
test('the newest work comes first', () => { const t = text(details()); expect(t.indexOf('Editing cart.ts')).toBeLessThan(t.indexOf('The total is wrong.')) })
test('under the step that the agent is on stands what it does in it, in order and with what', () => {
  const did = (n: number, over: object = {}) => ({ kind: 'did' as const, at: NOW + n, endedAt: NOW + n + 1_000, callId: `n${n}`, tool: 'Bash', text: `Call ${n}.`, target: 'npm', failed: false, step: 2, ...over })
  const steps = (over: Partial<RoundDetails>) => { const t = text(round(over)); return t.slice(t.indexOf('Steps'), t.indexOf('Task')) }
  const t = steps({ work: [did(0, { step: 1, text: 'Before.' }), ...[1, 2, 3, 4, 5, 6].map((n) => did(n)), did(7, { tool: 'Edit', target: '/a.ts', text: 'Editing a.ts', lines: { added: 4, removed: 1 } })] })
  expect([...t.matchAll(/Call \d\.|Editing a\.ts/g)].map(String)).toEqual(['Call 3.', 'Call 4.', 'Call 5.', 'Call 6.', 'Editing a.ts']); expect(t).toContain('Bash · npm'); expect(t).toContain('Edit · /a.ts · +4 −1 lines'); expect(t).toContain('Working out what to do next'); expect(t).not.toContain('Before.')
  expect(steps({ work: [did(1, { endedAt: undefined })] })).toMatch(/Call 1\.  now\n +Bash · npm\n\n/); expect(steps({ work: [] })).toContain('Starting this step')
  expect(steps({ status: 'finished', work: [did(1)] })).not.toContain('Call 1.')
})
test('steps that have not begun say so, and in a finished round all are done', () => {
  const checklist = { steps: ['One', 'Two', 'Three'], current: 2, revised: false }
  expect(text(round({ checklist }))).toMatch(/done +One\n.*now +Two\n(?: {11}.*\n)*.*to do +Three/); expect(text(round({ checklist, status: 'finished', progress: 100 }))).toMatch(/done +One\n.*done +Two\n.*done +Three/)
})
test('without a checklist there is no percentage', () => { const t = text(round({ checklist: undefined, progress: null })); expect(t).not.toContain('%'); expect(t).not.toContain('Steps') })
test('older rounds follow the newest', () => {
  const t = text(details({ rounds: [roundDetails({ request: 'first task', status: 'finished', progress: 100, result: 'first result', endedAt: NOW - 300_000 }), roundDetails({ index: 1, request: 'second task' })] }))
  const places = ['Round 2', 'second task', 'Tokens, whole run', 'Round 1', 'first task', 'first result'].map((part) => t.indexOf(part)); expect(places).not.toContain(-1); expect(places).toEqual([...places].sort((a, b) => a - b))
  expect(t).toMatch(/Round 1 +✓ Finished +100% +4m 40s/); expect(text(details())).not.toContain('Round')
})
test('the time goes on while it works, and stands still afterwards', () => {
  const at = (run: RunDetails, now: number) => draw(opened(run), now, 0, true).plain().join('\n')
  expect(at(details(), NOW + 60_000)).toContain('10m 40s'); expect(at(round({ status: 'finished' }), NOW + 60_000)).toContain('9m 40s')
})
test('a log that is gone', () => {
  const t = text(details({ fromLog: false, status: 'finished', rounds: [roundDetails({ status: 'finished', tools: [], files: [], errors: [], work: [], checklist: undefined, request: undefined })] }))
  expect(t).toContain('Claude Code has removed this log. These are the saved numbers.'); expect(t).not.toMatch(/^ *Work$/m); expect(text(details())).not.toContain('removed')
})
test('before there are details, and when there are none', () => { expect(text(undefined)).toContain('Reading the log'); expect(text(null)).toContain('This run can no longer be found.') })
test('says how much came earlier', () => expect(text(round({ earlier: 1_234 }))).toContain('1,234 earlier entries are not shown'))
test('the rating is shown in words', () => { expect(text(details({ status: 'finished', rating: 'up' }))).toContain('Rated good'); expect(text(details({ status: 'finished', rating: 'down' }))).toContain('Rated poor'); expect(text(details({ status: 'finished' }))).not.toContain('Rated') })

const LESSON = 'The tests need a build first.'
test('a note is a line of its own, marked in words', () => {
  const work: RoundDetails['work'] = [{ kind: 'did', at: NOW - 65_000, endedAt: NOW - 60_000, callId: 'c1', tool: 'Bash', text: 'Run the cart tests', failed: true }, { kind: 'note', at: NOW - 59_000, text: 'Subherd told it that "Run the cart tests" has failed 3 times.' }]
  expect(text(round({ work }))).toMatch(/\d\d:\d\d.* Subherd told it that "Run the cart tests" has failed 3 times\. {2}note\n.*Run the cart tests {2}failed, 5s/); expect(text(details())).not.toContain('  note')
})
test.each(HOSTILE)('a note about a call with %s stays plain, cut and inside the window', (_, bad) => {
  const said = noteText({ name: 'Bash', about: bad }); for (const width of [40, 80, 120]) {
    const g = draw(opened(round({ work: [{ kind: 'note', at: NOW, text: said }] }), width, 300), NOW, 0, true), rows = g.plain(); expect(rows.every((l) => stringWidth(l) === width)).toBe(true); expect(rows.join('')).not.toMatch(/[\p{C}]|\]0;/u)
    const all = rows.join('').replace(/\s/g, ''); expect(all).toContain('Subherdtolditthat"'); expect(all).toContain('"hasfailed3times.note'); expect(g.lines(24).join('').replace(/\x1b\[[0-9;]*m/g, '')).not.toMatch(/[\p{C}\p{Zl}\p{Zp}]/u)
  }
})
test('what would have helped is a part of its own and says who wrote it, also when the log is gone', () => {
  for (const run of [details({ lesson: LESSON }), details({ lesson: LESSON, fromLog: false })]) expect(text(run)).toMatch(/^What would have helped\n {2}The agent wrote: The tests need a build first\.\n {2}Written by the agent\. It may repeat text that it read\. Check it before\s+you act on it\.$/m)
  expect(text(details())).not.toContain('What would have helped')
  // It is about the whole run, so it stands once, however many rounds there are.
  expect(text(details({ lesson: LESSON, rounds: [roundDetails(), roundDetails({ index: 1 })] })).match(/What would have helped/g)).toHaveLength(1)
})
test.each(HOSTILE)('a lesson with %s stays plain, cut and inside the window', (_, bad) => {
  const lesson = lessonIn(`[[lesson]] ${bad}`)!
  for (const width of [40, 80, 120]) {
    const g = draw(opened(details({ lesson }), width, 300), NOW, 0, true), rows = g.plain(), from = rows.findIndex((l) => l.startsWith('What would have helped')), end = rows.findIndex((l) => l.includes('Written by the agent.'))
    expect(rows.every((l) => stringWidth(l) === width)).toBe(true); expect(from).toBeGreaterThan(0); expect(end - from).toBeLessThanOrEqual(2 + Math.ceil(302 / (Math.min(width, 100) - 2))); expect(rows.join('')).not.toMatch(/[\p{C}]|\]0;/u)
    expect(g.lines(24).join('').replace(/\x1b\[[0-9;]*m/g, '')).not.toMatch(/[\p{C}\p{Zl}\p{Zp}]/u); expect(rows.join('\n')).toContain('Tokens, whole run')
  }
})

describe('a long result', () => {
  const letters = Array.from({ length: 40_000 }, (_, i) => `${'abcd'[Math.floor(i / 10_000)]}${String(i % 10_000).padStart(4, '0')}`).join('')
  test('scrolls and stops at 5,000 letters', () => {
    let m = opened(round({ result: letters, status: 'finished', work: [] }), 80, 24), seen = ''
    for (let i = 0; i < 20; i++) { seen += lines(m).join('\n'); m = press(m, 'pagedown').model }
    expect(seen).toContain('The rest is in the desktop app or VS Code.')
    const joined = seen.replace(/\s/g, ''); expect(joined).toContain('a0000a0001'); expect(joined).toContain('a0999'); expect(joined).not.toContain('a1000')
  })
  test('one of exactly 5,000 is whole', () => { const t = text(round({ result: '§'.repeat(5_000) })); expect(t).not.toContain('The rest is'); expect(t.match(/§/g)!.join('')).toHaveLength(5_000) })
  test('keeps its lines', () => expect(text(round({ result: 'First\n\n- one\r\n- two' }))).toMatch(/First\n\n +- one\n +- two/))
})

describe('scrolling', () => {
  test('what is being read stays in its place, also while the step above it grows', () => {
    const work = (n: number) => round({ work: Array.from({ length: n }, (_, i) => ({ kind: 'did' as const, at: NOW + i, endedAt: NOW + i, callId: `c${i}`, tool: 'Bash', text: `Call ${i}.`, target: 'npm', failed: false, step: 2 })) })
    for (const [part, from] of [['Task', 1], ['Tokens, whole run', 1], ['Call 18.', 20]] as const) {
      let m = opened(work(from), 80, 14); const all = lines(opened(work(from), 80, 400)), at = all.findLastIndex((l) => l.includes(part)); m = { ...m, scroll: at - 2 }; const before = lines(m)[2]; expect(before).toContain(part)
      for (let n = from + 1; n < from + 9; n++) { m = withDetails(m, work(n)); expect(lines(m)[2]).toBe(before) }
    }
  })
  const long = round({ result: Array.from({ length: 300 }, (_, i) => `line ${i}`).join('\n') })
  test('stops at both ends', () => {
    const m = opened(long, 80, 24); expect(press(m, 'up').model.scroll).toBe(0); const end = press(m, 'end').model
    expect(press(end, 'down').model.scroll).toBe(end.scroll); expect(press(press(end, 'pageup').model, 'pagedown').model.scroll).toBe(end.scroll); expect(press(end, 'home').model.scroll).toBe(0)
    expect(lines(end).slice(2, -1).filter(Boolean).length).toBeGreaterThan(5)
  })
  test('the mascot never covers the header', () => { for (let scroll = 0; scroll < 9; scroll++) { const shown = lines({ ...opened(long, 80, 24), scroll }); expect(shown[0]).toMatch(/^Running/); expect(shown[1]).toBe(''); expect(shown.at(-1)).toMatch(/q quit$/) } })
  test('new work does not move what is being read', () => {
    const work = (n: number) => round({ work: Array.from({ length: n }, (_, i) => ({ kind: 'said' as const, at: NOW - 100_000 + i, text: `message ${i}` })) })
    const m = { ...opened(work(80), 80, 24), scroll: 60 }; const before = lines(m)[2]; expect(before).toMatch(/message \d+/)
    expect(lines(withDetails(m, work(83)))[2]).toBe(before); expect(withDetails({ ...m, scroll: 0 }, work(83)).scroll).toBe(0)
  })
  test('evidence is in view and marked', () => {
    const work = Array.from({ length: 150 }, (_, i) => ({ kind: 'did' as const, at: NOW - 100_000 + i, endedAt: NOW, callId: `c${i}`, tool: 'Bash', text: `call ${i}`, failed: i === 20 }))
    const m = opened(round({ work }), 80, 24, ['c20']); const shown = lines(m); expect(shown.filter((l) => l.startsWith('>'))).toHaveLength(1); expect(shown.find((l) => l.startsWith('>'))).toContain('call 20')
    expect(withDetails({ ...m, scroll: 0 }, round({ work })).scroll).toBe(0)
  })
})

test.each(['x'.repeat(9_999), '一个非常长的中文名字'.repeat(40), 'a\x1b]0;evil\x07\x1b[2J\x1b[31mb\x9b2J', '\u202eevil\u2066', '👨‍👩‍👧👍🏽🇮🇹🫠'.repeat(30), `a${'\u0301'.repeat(5_000)}`, '\ud83d', ''])('the text %j stays plain and inside the window', (bad) => {
  const run = details({
    agentType: bad, title: bad, model: bad, status: 'finished', nested: [{ id: 'n', agentType: bad, title: bad, status: 'failed' }],
    rounds: [roundDetails({ request: bad, result: bad, checklist: { steps: [bad, bad], current: 1, revised: false }, tools: [{ name: bad, count: 1, failed: 0 }], files: [bad], errors: [{ callId: 'c', at: NOW, text: bad }], work: [{ kind: 'said', at: NOW, text: bad }, { kind: 'did', at: NOW, callId: 'c', tool: bad, text: bad, target: bad, failed: true }] })],
  })
  for (const width of [40, 80, 120]) {
    const g = draw(opened(run, width, 300), NOW, 0, true)
    expect(g.plain().every((l) => stringWidth(l) === width)).toBe(true)
    expect(g.lines(24).join('').replace(/\x1b\[[0-9;]*m/g, '')).not.toMatch(/[\p{C}\p{Zl}\p{Zp}]/u); expect(g.plain().join('')).not.toContain('evil\x07'); expect(g.plain().join('')).not.toContain(']0;')
  }
})
