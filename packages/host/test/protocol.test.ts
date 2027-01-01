import { expect, test } from 'vitest'
import { fromArguments, readCall, toArgument } from '../src/protocol.js'

test('accepts the calls the screens may make', () => {
  expect(readCall('getDetails', ['a1', ['c1']])).toEqual({ method: 'getDetails', args: ['a1', ['c1']] })
  expect(readCall('getLessons', [])).toEqual({ method: 'getLessons', args: [] })
  for (const args of [['a1', 'up'], ['a1', 'down'], ['a1', null]]) expect(readCall('rate', args)).toEqual({ method: 'rate', args })
  for (const args of [['i1', true], ['i1', false]]) expect(readCall('dismiss', args)).toEqual({ method: 'dismiss', args })
  expect(readCall('getHistory', [])).toEqual({ method: 'getHistory', args: [] })
  for (const patch of [{ tokenLimit: 5, mascots: { a: null } }, { agentNotes: false }, { agentNotes: true }, { limitAsked: true, notify: false, stopAtLimit: true }]) expect(readCall('changeSettings', [patch])).toEqual({ method: 'changeSettings', args: [patch] })
})
test.each([
  ['getState', []], ['constructor', []], ['__proto__', []], [undefined, []], [{}, []],
  ['getDetails', []], ['getDetails', ['a']], ['getDetails', [1, []]], ['getDetails', ['', []]], ['getDetails', ['x'.repeat(201), []]], ['getDetails', ['a', 'b']], ['getDetails', ['a', [1]]], ['getDetails', ['a', Array(101).fill('c')]], ['getDetails', 'a1'],
  ['rate', ['a1']], ['rate', ['a1', 'sideways']], ['rate', ['', 'up']], ['rate', ['a1', undefined]], ['dismiss', ['i1']], ['dismiss', ['i1', 'yes']], ['dismiss', [null, true]], ['getLessons', ['a']], ['review', ['a1', null]],
  ['changeSettings', []], ['changeSettings', [null]], ['changeSettings', [[]]], ['changeSettings', [{ surprise: 1 }]], ['changeSettings', [{ claudeReviews: true }]], ['changeSettings', [{ agentNotes: 'no' }]], ['changeSettings', [{ agentNotes: null }]], ['changeSettings', [{ dismissed: { a: true } }]], ['changeSettings', [{ mascots: { a: { body: 'x'.repeat(20_001) } } }]],
  ...['limitAsked', 'notify', 'stopAtLimit'].flatMap((name) => ['yes', null, 1].map((v): [string, unknown[]] => ['changeSettings', [{ [name]: v }]])),
  ['getHistory', ['a']], ['getHistory', undefined],
])('refuses %s %j', (method, args) => expect(readCall(method, args)).toBeNull())
test('the commands for the add-on reach the window as they are, whatever is in them', () => {
  const commands = { addonCommand: 'add "C:\\José\'s $data\\100%"\ninstall', removeCommand: "remove 'é' && \ud800", typeIn: 'a terminal' }, argument = toArgument(commands)
  expect(argument).toMatch(/^[\w%.!~*'()-]+=[\w%.!~*'()-]+$/); expect(fromArguments(['--other=1', argument])).toEqual(commands); expect(fromArguments(['--other=1'])).toEqual({ addonCommand: '', removeCommand: '', typeIn: 'a terminal' })
})
