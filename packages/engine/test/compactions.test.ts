import { expect, test } from 'vitest'
import { CompactionReader } from '../src/compactions.js'

const at = '2026-12-27T10:00:00.000Z'
const sent = (uuid: string, first: string, model = 'claude-opus-5-6') => JSON.stringify({ uuid, parentUuid: null, type: 'attachment', timestamp: at, attachment: { type: 'model_call', source: 'compact', sent: { model, from: { runs: [{ first, last: 'z', count: 3 }, { first: 'own', last: 'own', count: 1 }] } } } })
const between = (uuid: string, parentUuid: string) => JSON.stringify({ uuid, parentUuid, type: 'user', timestamp: at, message: { role: 'user', content: 'private words' } })
const came = (parentUuid: string, requestId: string, usage: object | null) => JSON.stringify({ uuid: `c-${requestId}`, parentUuid, type: 'attachment', timestamp: at, attachment: { type: 'model_call', source: 'compact', came: { requestId, usage } } })
const read = (...lines: string[]) => { const r = new CompactionReader(); lines.forEach((l) => r.push(l)); return r.found }

test('links an answer to the first message it summarised, with its model and tokens', () => {
  expect(read(sent('s', 'm1'), between('u', 's'), came('u', 'r1', { output_tokens: 7, cache_read_input_tokens: 100 }))).toEqual([{
    from: 'm1', use: { messageId: 'r1', at: Date.parse(at), model: 'claude-opus-5-6', speed: 'standard', usage: { input: 0, output: 7, cacheRead: 100, cacheWrite5m: 0, cacheWrite1h: 0 } },
  }])
})
test('keeps two calls that overlap apart', () => {
  const found = read(sent('s1', 'm1', 'a'), sent('s2', 'm2', 'b'), between('u1', 's1'), between('u2', 's2'), came('u2', 'r2', { output_tokens: 2 }), came('u1', 'r1', { output_tokens: 1 }))
  expect(found.map((f) => [f.from, f.use.model, f.use.usage.output])).toEqual([['m2', 'b', 2], ['m1', 'a', 1]])
})
test('ignores cancelled calls, answers without a request, and damaged lines', () => {
  expect(read(sent('s', 'm1'), came('s', 'r1', null), came('nobody', 'r2', { output_tokens: 1 }), '{"uuid":', '[]', 'null', '{}')).toEqual([])
})
