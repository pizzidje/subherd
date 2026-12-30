import { describe, expect, test } from 'vitest'
import { FAILING_NOTE, NOTE_START } from '../src/note-text.js'
import { parseRow } from '../src/rows.js'

const timestamp = '2026-12-27T10:00:00.000Z'
const at = Date.parse(timestamp)
const row = (o: object) => JSON.stringify({ timestamp, cwd: '/work/app', ...o })
const assistant = (message: object, extra: object = {}) =>
  parseRow(row({ type: 'assistant', message: { id: 'm1', model: 'claude-opus-5-6', content: [], stop_reason: 'tool_use', ...message }, ...extra }))

describe('responses', () => {
  test('reads text, tool uses and token counts with both kinds of cache write', () => {
    expect(assistant({
      content: [{ type: 'text', text: 'hello' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }],
      usage: { input_tokens: 3, output_tokens: 5, cache_read_input_tokens: 7, cache_creation_input_tokens: 30, speed: 'standard',
        cache_creation: { ephemeral_5m_input_tokens: 10, ephemeral_1h_input_tokens: 20 } },
    })).toEqual({
      kind: 'response', at, cwd: '/work/app', messageId: 'm1', model: 'claude-opus-5-6', speed: 'standard',
      usage: { input: 3, output: 5, cacheRead: 7, cacheWrite5m: 10, cacheWrite1h: 20 }, usageKnown: true,
      texts: ['hello'], toolUses: [{ id: 't1', name: 'Bash', input: { command: 'ls' } }], stopReason: 'tool_use', apiError: false,
    })
  })
  test.each([-1, 1e9, 1e308, '9', null, {}])('%s is no number of tokens', (output_tokens) => expect(assistant({ usage: { input_tokens: 3, output_tokens } })).toMatchObject({ usage: { input: 3, output: 0 } }))
  test('counts cache writes as 5 minute ones when the split is missing', () => {
    expect(assistant({ usage: { cache_creation_input_tokens: 30 } })).toMatchObject({ usage: { cacheWrite5m: 30, cacheWrite1h: 0 } })
  })
  test('missing usage is zero and missing speed is standard', () => {
    expect(assistant({})).toMatchObject({ speed: 'standard', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 } })
  })
  test('marks API errors', () => {
    expect(assistant({}, { isApiErrorMessage: true })).toMatchObject({ apiError: true })
  })
  test('skips damaged blocks and non-numeric counts', () => {
    expect(assistant({ content: [null, 5, { type: 'text' }, { type: 'tool_use' }], usage: { input_tokens: 'x', output_tokens: -4 } }))
      .toMatchObject({ texts: [], toolUses: [], usage: { input: 0, output: 0 } })
  })
})

describe('user rows', () => {
  test('any tool result makes it a tool result row', () => {
    expect(parseRow(row({ type: 'user', message: { content: [
      { type: 'tool_result', tool_use_id: 't1', is_error: true }, { type: 'tool_result', tool_use_id: 't2' }, { type: 'text', text: 'note' }] } })))
      .toEqual({ kind: 'tool-results', at, cwd: '/work/app', results: [{ id: 't1', isError: true }, { id: 't2', isError: false }] })
  })
  test('messages Claude Code writes itself are automatic; follow-ups from the parent or another agent are not', () => {
    const kind = (o: object) => parseRow(row({ type: 'user', message: { content: 'x' }, ...o }))
    expect(kind({})).toMatchObject({ automatic: false })
    expect(kind({ isMeta: true })).toMatchObject({ automatic: true })
    expect(kind({ isMeta: true, origin: { kind: 'task-notification' } })).toMatchObject({ automatic: true })
    expect(kind({ isMeta: true, origin: { kind: 'coordinator' } })).toMatchObject({ automatic: false })
    expect(kind({ isMeta: true, origin: { kind: 'peer' } })).toMatchObject({ automatic: false })
  })
  test('an interruption is not a request, but it is told', () => {
    for (const text of ['[Request interrupted by user]', '[Request interrupted by user for tool use]'])
      expect(parseRow(row({ type: 'user', message: { content: [{ type: 'text', text }] } }))).toMatchObject({ kind: 'interrupted' })
  })
  test('text content is a prompt, as a string or as blocks', () => {
    expect(parseRow(row({ type: 'user', message: { content: 'do it' } }))).toMatchObject({ kind: 'prompt', text: 'do it' })
    expect(parseRow(row({ type: 'user', message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }))).toMatchObject({ kind: 'prompt', text: 'a\nb' })
  })
})

test.each([
  ['empty', ''], ['half written', '{"type":'], ['array', '[]'], ['null', 'null'], ['number', '4'],
  ['other type', row({ type: 'attachment' })],
  ['no timestamp', JSON.stringify({ type: 'user', message: { content: 'x' } })],
  ['bad timestamp', JSON.stringify({ type: 'user', timestamp: 'soon', message: { content: 'x' } })],
  ['no message', row({ type: 'assistant' })],
])('ignores a row that is %s', (_name, line) => {
  expect(parseRow(line)).toBeNull()
})

describe('notes', () => {
  const attachment = { type: 'hook_additional_context', hookEvent: 'PostToolUseFailure', toolUseID: 'toolu_1', content: [FAILING_NOTE] }
  const note = (o: object = {}, extra: object = {}) => parseRow(JSON.stringify({ type: 'attachment', timestamp, attachment: { ...attachment, ...o }, ...extra }))
  test("the note that the plugin's hook added after a failed call", () => {
    expect(note()).toEqual({ at, kind: 'note', callId: 'toolu_1' })
    expect(note({}, { uuid: 'u1', agentId: 'a1', cwd: '/work/app', hookName: 'PostToolUseFailure:Bash' })).toEqual({ at, cwd: '/work/app', kind: 'note', callId: 'toolu_1' })
    expect(note({ toolUseID: undefined })).toEqual({ at, kind: 'note' })
  })
  test.each([
    ['another event', { hookEvent: 'PostToolUse' }], ['another text', { content: ['Something else'] }], ['text before the note', { content: [`Look: ${NOTE_START}x`] }],
    ['no list', { content: FAILING_NOTE }], ['nothing', { content: [] }], ['not only texts', { content: [FAILING_NOTE, 5] }], ['the success of the hook', { type: 'hook_success' }],
  ])('no note: %s', (_name, o) => { expect(note(o)).toBeNull() })
  test('no note without a time', () => { expect(note({}, { timestamp: undefined })).toBeNull() })
  test('a message that starts like a note stays a message', () => {
    expect(parseRow(row({ type: 'user', message: { content: FAILING_NOTE } }))).toMatchObject({ kind: 'prompt' })
    expect(assistant({ content: [{ type: 'text', text: FAILING_NOTE }] })).toMatchObject({ kind: 'response' })
  })
})
