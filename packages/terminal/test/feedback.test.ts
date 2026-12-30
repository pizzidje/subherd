import stringWidth from 'string-width'
import { expect, test } from 'vitest'
import type { FeedbackItem } from '@subherd/engine/browser'
import { lessonIn } from '../../engine/src/checklist.js'
import { feedback, HOSTILE } from '../../ui/test/made-up.js'
import { feedbackLines } from '../src/feedback.js'
import { Grid } from '../src/grid.js'
import { drawLines } from '../src/lines.js'

function shown(items: FeedbackItem[], width = 40, selected?: string): string[] {
  const { lines } = feedbackLines(items, width, selected), g = new Grid(width, lines.length)
  drawLines(g, 0, lines); return g.plain()
}
const text = (...args: Parameters<typeof shown>) => shown(...args).map((l) => l.trimEnd()).join('\n')

test('an item in full', () => {
  expect(text([feedback(), feedback({ id: 'i2', label: 'Instructions', what: 'It got stuck in 3 runs.', todo: 'Tell it what to do when a step takes too long.' })], 40, 'i1')).toMatchInlineSnapshot(`
    "This run
    > my-bug-finder
      "Run the tests" failed 3 times.
      Open the evidence to see why.

    Instructions
      my-bug-finder
      It got stuck in 3 runs.
      Tell it what to do when a step takes
      too long.
    "
  `)
})
test("an agent's own words are marked as such", () => {
  const t = text([feedback({ what: 'The tests need a build first.', todo: 'If it is right, use it.', fromAgent: true })], 80); expect(t).toMatch(/^ {2}The agent wrote: The tests need a build first\.\n {2}Written by the agent\. It may repeat text that it read\. Check it before you act\n {2}on it\.\n {2}If it is right, use it\./m); expect(text([feedback()], 80)).not.toMatch(/Written by the agent|The agent wrote/)
})
test.each(HOSTILE)('a suggestion with %s stays plain, cut and in its place', (_, bad) => {
  const what = lessonIn(`[[lesson]] ${bad}`)!; for (const width of [38, 60]) { const rows = shown([feedback({ what, fromAgent: true }), feedback({ id: 'i2' })], width); expect(rows.length).toBeLessThan(25); expect(rows.every((r) => stringWidth(r) === width)).toBe(true); expect(rows.join('')).not.toMatch(/[\p{C}]|\]0;/u); expect(rows.join('\n')).toContain('"Run the tests" failed 3 times.') }
})
test('groups come in their own order and empty ones are left out', () => {
  const t = text([feedback({ id: 'k', label: 'Keep or discard' }), feedback({ id: 'r', label: 'This run' })]); expect(t.indexOf('This run')).toBeLessThan(t.indexOf('Keep or discard')); expect(t).not.toContain('Instructions')
})
test('knows where each item stands', () => {
  const items = [feedback(), feedback({ id: 'i2' }), feedback({ id: 'i3', label: 'Instructions' })], { lines, at } = feedbackLines(items, 40)
  expect(at.map((p) => p.id)).toEqual(['i1', 'i2', 'i3']); expect(at[0]!.top).toBe(0); expect(at.at(-1)!.end).toBe(lines.length)
  const rows = shown(items); for (const { y } of at) expect(rows[y]).toContain('my-bug-finder')
})
test('nothing', () => expect(text([])).toBe('Nothing to improve right now.'))
test.each(['x'.repeat(500), '中文'.repeat(99), 'a\x1b]0;evil\x07b\x1b[2Jc\nd', '👨‍👩‍👧'.repeat(50)])('the text %j stays plain and in its column', (bad) => {
  for (const width of [38, 60]) { const rows = shown([feedback({ agentType: bad, what: bad, todo: bad })], width); expect(rows.every((r) => stringWidth(r) === width)).toBe(true); expect(rows.join('')).not.toMatch(/[\p{C}]|\]0;/u) }
})
