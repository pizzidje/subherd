import { expect, test } from 'vitest'
import { actionOf, activityOf, factsOf, firstOf, lastOf, shorten } from '../src/words.js'
import { call, round, runState } from './states.js'

const doing = (name: string, target?: string) => activityOf(runState('a', { round: round({ toolCalls: [call('1', name, target ? { target } : {})] }) }))

test('names the checklist step being worked on', () => {
  const checklist = { steps: ['Read', 'Write tests'], current: 2, revised: false }
  expect(activityOf(runState('a', { round: round({ checklist, toolCalls: [call('1', 'Bash')] }) }))).toBe('Write tests')
})
test.each([
  ['Bash', 'npm', 'Running npm'], ['Bash', undefined, 'Running a command'], ['Read', '/a/b/notes.md', 'Reading notes.md'], ['Read', 'C:\\a\\notes.md', 'Reading notes.md'],
  ['Edit', '/a/notes.md', 'Editing notes.md'], ['Write', '/a/notes.md', 'Editing notes.md'], ['Grep', undefined, 'Searching files'], ['Glob', undefined, 'Searching files'],
  ['WebFetch', undefined, 'Reading a page'], ['WebSearch', undefined, 'Searching the web'], ['Agent', undefined, 'Starting an agent'],
  ['mcp__some-server__do_thing', undefined, 'Using do thing'], ['Monitor', undefined, 'Using Monitor'],
])('%s %s is "%s"', (name, target, text) => expect(doing(name, target)).toBe(text))
const explained = (name: string, about: string, target?: string) => activityOf(runState('a', { round: round({ toolCalls: [call('1', name, { about, target })] }) }))
test.each([
  ['Bash', 'Run the checkout tests', 'Run the checkout tests'], ['Grep', 'applyDiscount', 'Searching files for "applyDiscount"'], ['Glob', '**/*.test.ts', 'Looking for files like **/*.test.ts'],
  ['WebSearch', 'stripe webhooks', 'Searching the web for "stripe webhooks"'], ['WebFetch', 'docs.example.com', 'Reading docs.example.com'], ['Agent', 'Check the design', 'Starting an agent: Check the design'],
  ['mcp__sim__control', 'tap Sign in button', 'Using control: tap Sign in button'], ['Skill', 'code-review', 'Using the code-review skill'],
])('%s with "%s" explains itself', (name, about, text) => expect(explained(name, about)).toBe(text))
test('an agent with a checklist also shows what it does within the step', () => {
  const checklist = { steps: ['Read', 'Write tests'], current: 2, revised: false }, toolCalls = [call('1', 'Edit', { target: '/a/cart.test.ts' })]
  expect(actionOf(runState('a', { round: round({ checklist, toolCalls }) }))).toBe('Editing cart.test.ts')
  expect(actionOf(runState('a', { round: round({ toolCalls }) }))).toBeNull(); expect(actionOf(runState('a', { round: round({ checklist }) }))).toBeNull()
  expect(actionOf(runState('a', { status: 'finished', round: round({ checklist, toolCalls }) }))).toBeNull()
})
test('between two calls it keeps naming the last one', () => {
  expect(activityOf(runState('a', { round: round({ toolCalls: [call('1', 'Read', { target: 'x', endedAt: 1 }), call('2', 'Bash', { target: 'npm', endedAt: 2 })] }) }))).toBe('Running npm')
})
test('without calls, or once over, it is the title', () => {
  expect(activityOf(runState('a'))).toBe('Test things')
  expect(activityOf(runState('a', { status: 'finished', round: round({ toolCalls: [call('1', 'Bash')] }) }))).toBe('Test things')
  expect(activityOf(runState('a', { meta: { description: '' } as never }))).toBe('Starting')
})

const usual = { rounds: 9, toolCalls: { median: 44, p90: 50 }, durationMs: { median: 1, p90: 1 }, tokens: { median: 1, p90: 1 } }
const facts = (n: number, o = {}) => factsOf(runState('a', { round: round({ toolCalls: Array.from({ length: n }, (_, i) => call(`${i}`, 'Bash')) }), ...o }))
test('facts stand in for a percentage, and only then', () => {
  expect(facts(45, { usual })).toBe('45 tool calls, usually about 44')
  expect(facts(52, { usual })).toBe('52 tool calls, longer than usual')
  expect(facts(45)).toBe('45 tool calls'); expect(facts(1)).toBe('1 tool call'); expect(facts(0)).toBe('No tool calls yet')
  expect(facts(45, { usual, progress: 50 })).toBeNull()
})
test('a long text is cut, but never in the middle of an emoji', () => {
  expect(shorten('a'.repeat(200))).toBe('a'.repeat(200)); expect(shorten('a'.repeat(201))).toBe(`${'a'.repeat(200)}…`)
  expect(shorten(`${'a'.repeat(199)}🦊b`)).toBe(`${'a'.repeat(199)}…`); expect(shorten(`${'a'.repeat(198)}🦊b`)).toBe(`${'a'.repeat(198)}🦊…`)
})
test('the start and the end of a text have no half emoji either', () => {
  expect(firstOf('ab🦊', 3)).toBe('ab'); expect(firstOf('ab🦊', 4)).toBe('ab🦊'); expect(firstOf('ab', 9)).toBe('ab'); expect(lastOf('🦊ab', 3)).toBe('ab'); expect(lastOf('🦊ab', 4)).toBe('🦊ab'); expect(lastOf('ab', 9)).toBe('ab')
})
