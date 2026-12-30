import { expect, test } from 'vitest'
import { readPage } from '../src/messages.js'

test('reads the three messages a page may send', () => {
  expect(readPage({ type: 'ready' })).toEqual({ type: 'ready' }); expect(readPage({ type: 'retry' })).toEqual({ type: 'retry' })
  expect(readPage({ type: 'call', id: 3, method: 'rate', args: ['a1', 'up'] })).toEqual({ type: 'call', id: 3, method: 'rate', args: ['a1', 'up'] })
})
test('leaves the method and its arguments to the check of the call', () => {
  expect(readPage({ type: 'call', id: 0, method: 7 })).toEqual({ type: 'call', id: 0, method: 7, args: undefined })
})
test('passes on nothing that was not asked for', () => {
  expect(readPage({ type: 'ready', shown: 1 })).toEqual({ type: 'ready' }); expect(readPage({ type: 'call', id: 1, method: 'a', args: [], more: 1 })).toEqual({ type: 'call', id: 1, method: 'a', args: [] })
})
test.each([undefined, null, 'ready', 5, true, [], ['ready'], {}, { type: 'open' }, { type: 'shown' }, { type: 'constructor' }, { type: ['ready'] }])('refuses %j', (value) => { expect(readPage(value)).toBeNull() })
test.each([undefined, null, '1', 1.5, NaN, Infinity, {}])('refuses a call with the ID %j', (id) => { expect(readPage({ type: 'call', id, method: 'getHistory', args: [] })).toBeNull() })
