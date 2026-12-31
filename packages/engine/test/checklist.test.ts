import { expect, test } from 'vitest'
import { lessonIn, percent, plainLines, stepOf, updateChecklist } from '../src/checklist.js'

const four = { steps: ['Read', 'Test', 'Build', 'Verify'], current: 2, revised: false }

test('reads a plan and the current step', () => {
  const c = updateChecklist(undefined, '[[plan]] Read | Test | Build | Verify\n[[step 2/4]] Test')!
  expect(c).toEqual(four)
  expect(percent(c)).toBe(25)
})
test('nothing begun, and the first step begun, are both 0%', () => {
  expect(percent({ ...four, current: 0 })).toBe(0)
  expect(percent({ ...four, current: 1 })).toBe(0)
})
test('a new plan replaces the old one and is marked as revised', () => {
  expect(updateChecklist(four, '[[plan]] A | B')).toEqual({ steps: ['A', 'B'], current: 0, revised: true })
})
test('repeating the same plan changes nothing', () => {
  expect(updateChecklist(four, '[[plan]] Read | Test | Build | Verify')).toEqual(four)
})
test('markers inside a sentence, inline code or a code block are ignored', () => {
  expect(updateChecklist(undefined, 'Use `[[plan]] a | b` lines')).toBeUndefined()
  expect(updateChecklist(undefined, '```\n[[plan]] a | b\n```')).toBeUndefined()
  expect(updateChecklist(undefined, '```\ncode\n```\n[[plan]] a | b')?.steps).toEqual(['a', 'b'])
})
test('steps that do not fit the plan are ignored', () => {
  expect(updateChecklist(four, '[[step 9/4]] x')).toEqual(four)
  expect(updateChecklist(four, '[[step 0/4]] x')).toEqual(four)
  expect(updateChecklist(four, '[[step 3/5]] x')).toEqual(four)
  expect(updateChecklist(undefined, '[[step 1/3]] x')).toBeUndefined()
})
test('plans with 1 step or more than 20 are ignored', () => {
  expect(updateChecklist(undefined, '[[plan]] only')).toBeUndefined()
  expect(updateChecklist(undefined, `[[plan]] ${Array.from({ length: 21 }, (_, i) => i).join(' | ')}`)).toBeUndefined()
})
test('Windows line endings are fine', () => {
  expect(updateChecklist(undefined, '[[plan]] a | b\r\n[[step 1/2]] a\r\n')).toEqual({ steps: ['a', 'b'], current: 1, revised: false })
})
test('a plan inside a code block that itself contains a code block is ignored', () => {
  expect(updateChecklist(undefined, '````\n```\n[[plan]] a | b\n```\n[[plan]] a | b\n````')).toBeUndefined()
  expect(updateChecklist(undefined, '```\n~~~\n```\n[[plan]] a | b')?.steps).toEqual(['a', 'b'])
})

test('a lesson is the text of the last [[lesson]] line, trimmed, with single spaces', () => {
  expect(lessonIn('Done.\n[[lesson]]   Run  the\tbuild first.  \r\nBye')).toBe('Run the build first.')
  expect(lessonIn('[[lesson]] one\n[[lesson]] two')).toBe('two')
  expect(lessonIn('[[lesson]]no space')).toBe('no space')
})
test('no lesson inside a sentence, a code block, or when it is empty', () => {
  for (const text of ['Write `[[lesson]] x`', ' [[lesson]] x', '```\n[[lesson]] x\n```', '````\n```\n[[lesson]] x\n````', '~~~\n[[lesson]] x', '[[lesson]]   ', '[[lesson]] a\n[[lesson]]', 'nothing']) expect(lessonIn(text)).toBeUndefined()
  expect(lessonIn('```\ncode\n```\n[[lesson]] after')).toBe('after')
})
test('a long lesson is cut at 300 characters', () => {
  expect(lessonIn(`[[lesson]] ${'x'.repeat(300)}`)).toBe('x'.repeat(300))
  expect(lessonIn(`[[lesson]] ${'x'.repeat(10_000)}`)).toBe(`${'x'.repeat(300)}…`)
})
test('the lines outside code blocks', () => { expect([...plainLines('a\r\n```js\nb\n```\nc')]).toEqual(['a', 'c']) })
test('a long lesson never ends in the middle of an emoji', () => { expect(lessonIn(`[[lesson]] ${'a'.repeat(299)}🦊b`)).toBe(`${'a'.repeat(299)}…`) })

test('the step is the one being worked on, from the plan until the run has finished', () => {
  const plan = updateChecklist(undefined, '[[plan]] a | b')!; expect(stepOf(plan, 'working')).toEqual({ number: 1, of: 2 })
  const second = updateChecklist(plan, '[[step 2/2]] b')!; expect(stepOf(second, 'working')).toEqual({ number: 2, of: 2 }); expect(stepOf(second, 'stopped')).toEqual({ number: 2, of: 2 })
  expect(stepOf(second, 'finished')).toBeNull(); expect(stepOf(undefined, 'working')).toBeNull()
})
