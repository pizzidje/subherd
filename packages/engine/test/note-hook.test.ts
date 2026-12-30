import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { answer } from '../src/note-hook.js'
import { ANNOUNCEMENT, FAILING_NOTE, REMINDER } from '../src/note-text.js'
import { FakeClaude, says, user } from './fake-claude.js'
import { canLink, everythingIn } from './helpers.js'

let fake: FakeClaude
beforeEach(() => { fake = new FakeClaude() })
afterEach(() => { vi.unstubAllEnvs(); fake.remove() })
const INPUT = { command: 'npm test SECRET' }
const failure = (id: string) => ({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: `t-${id}`, is_error: true, content: 'SECRET' }] } })
const failures = (...ids: string[]) => ids.flatMap((id) => [says(id, { tool: 'Bash', input: INPUT }), failure(id)])
const base = (id = 'a1') => ({ session_id: 's1', transcript_path: fake.mainLog, cwd: '/work/my-app', prompt_id: 'p', agent_id: id, agent_type: 'qa' })
const starts = (id = 'a1', more: object = {}) => ({ ...base(id), hook_event_name: 'SubagentStart', ...more })
const fails = (id = 'a1', more: object = {}) => ({ ...base(id), hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { ...INPUT, description: 'Again' }, tool_use_id: 't-now', error: 'SECRET', is_interrupt: false, duration_ms: 5, model: 'made-up', ...more })
const ask = (input: unknown, now?: () => number) => answer(input, { dataDir: fake.dataDir, now })
const says_ = (hookEventName: string, additionalContext: string) => JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } })
const NOTE = says_('PostToolUseFailure', FAILING_NOTE), HELLO = says_('SubagentStart', ANNOUNCEMENT), REMINDED = says_('SubagentStart', `${ANNOUNCEMENT} ${REMINDER}`)
const settings = (text: string) => { mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(join(fake.dataDir, 'settings.json'), text) }
/** A run whose next failure is the third. */
const trouble = (id = 'a1') => fake.add(fake.log(id), user('go'), ...failures(`${id}-1`, `${id}-2`))

test('a run starts with the announcement, which writes nothing', async () => { expect(await ask(starts())).toBe(HELLO); expect(readdirSync(fake.root)).toEqual(['claude']) })
test('the third failure gets the note, the fourth nothing, and nothing from the log is in it', async () => {
  fake.add(fake.log('a1'), user('go'), ...failures('1')); expect(await ask(fails())).toBe(''); expect(readdirSync(fake.root)).toEqual(['claude'])
  fake.add(fake.log('a1'), ...failures('2')); const note = await ask(fails()); expect(note).toBe(NOTE); expect(note).not.toContain('SECRET'); expect(await ask(fails('a1', { tool_use_id: 't-next' }))).toBe('')
})
test('a fix between the runs of a test means no note', async () => {
  trouble(); fake.add(fake.log('a1'), says('fix', { tool: 'Edit', input: { file_path: '/a.ts' } }), { type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: 't-fix' }] } }); expect(await ask(fails())).toBe('')
})
test('two calls that fail at the same moment get one note', async () => {
  trouble(); const notes = await Promise.all(Array.from({ length: 6 }, (_, i) => ask(fails('a1', { tool_use_id: `t-${i}` })))); expect(notes.filter(Boolean)).toEqual([NOTE])
})
test('after a note the next run of that agent is reminded once', async () => {
  trouble(); await ask(fails()); expect(await ask(starts('a2'))).toBe(REMINDED); expect(await ask(starts('a3'))).toBe(HELLO); expect(await ask(starts('a4', { agent_type: 'other' }))).toBe(HELLO)
})
test('nothing for a call that the user interrupted', async () => { trouble(); expect(await ask(fails('a1', { is_interrupt: true }))).toBe('') })
test('nothing in the Claude folder is written', async () => { trouble(); const before = everythingIn(fake.claudeDir); await ask(starts('a2')); await ask(fails()); expect(everythingIn(fake.claudeDir)).toEqual(before) })

test('old records are deleted only after the note is given, by whoever asked for it', async () => {
  const old = join(fake.dataDir, 'notes', '0123456789abcdef-old.json'), work: (() => Promise<void>)[] = [], later = (w: () => Promise<void>) => { work.push(w) }
  mkdirSync(join(old, '..'), { recursive: true }); writeFileSync(old, '{"version":1,"at":1}'); trouble()
  await answer(starts('a2'), { dataDir: fake.dataDir, later }); expect(work).toEqual([]); expect(await answer(fails(), { dataDir: fake.dataDir, later })).toBe(NOTE); expect(existsSync(old)).toBe(true); expect(work).toHaveLength(1)
  await work[0]!(); expect(existsSync(old)).toBe(false); expect(readdirSync(join(old, '..'))).toHaveLength(1)
})

describe('nothing at all', () => {
  const never = async (more: object) => { trouble(); expect([await ask(starts('a1', more)), await ask(fails('a1', more))]).toEqual(['', '']); expect(readdirSync(fake.root).filter((f) => f === 'data')).toEqual([]) }
  test.each([[undefined], [null], [7], ['text'], [[]], [{}]])('for %j', async (input) => { expect(await ask(input)).toBe('') })
  test('in the main session', () => never({ agent_id: undefined }))
  test.each([['..'], ['.a'], ['a/b'], ['a\\b'], ['../a1'], ['a1\n'], ['a\0'], [''], ['x'.repeat(201)], [7], [['a1']]])('for the agent %j', (agent_id) => never({ agent_id }))
  test.each([['..'], ['../s1'], ['s2'], [''], [null]])('for the session %j', (session_id) => never({ session_id }))
  test.each([[undefined], [7], ['x'.repeat(201)]])('for an agent type like %j', (agent_type) => never({ agent_type }))
  test('for a log that has no full path or another name', async () => { for (const transcript_path of ['s1.jsonl', './s1.jsonl', join(fake.root, 'other.jsonl'), join(fake.root, 's1'), 7, undefined]) await never({ transcript_path }) })
  test('for other events', async () => { for (const hook_event_name of ['PostToolUse', 'constructor', undefined, 7]) await never({ hook_event_name }) })
  test('for a call without a name, an ID or an input', async () => { trouble(); for (const more of [{ tool_name: 7 }, { tool_use_id: undefined }, { tool_input: 'x' }, { tool_input: null }]) expect(await ask(fails('a1', more))).toBe('') })
  test.each(['{"agentNotes":false}', '{"agentNotes":"yes"}', '{"agentNotes":null}', '{ broken', '', '[]', 'null'])('with %j as the settings', async (text) => {
    settings(text); trouble(); const before = everythingIn(fake.dataDir); expect([await ask(starts()), await ask(fails())]).toEqual(['', '']); expect(everythingIn(fake.dataDir)).toEqual(before)
  })
  test('when the settings cannot be read', async () => { mkdirSync(join(fake.dataDir, 'settings.json'), { recursive: true }); trouble(); expect([await ask(starts()), await ask(fails())]).toEqual(['', '']); expect(readdirSync(fake.dataDir)).toEqual(['settings.json']) })
  test("when the data folder is Claude Code's", async () => {
    trouble(); vi.stubEnv('CLAUDE_CONFIG_DIR', fake.claudeDir); const before = everythingIn(fake.root)
    for (const dataDir of [fake.claudeDir, join(fake.claudeDir, 'x'), fake.root]) for (const input of [starts(), fails()]) expect(await answer(input, { dataDir })).toBe('')
    expect(everythingIn(fake.root)).toEqual(before)
  })
  test("when the folder for the records leads into Claude Code's", async () => {
    trouble(); vi.stubEnv('CLAUDE_CONFIG_DIR', fake.claudeDir); mkdirSync(fake.dataDir); const inside = join(fake.claudeDir, 'mine'); mkdirSync(inside); symlinkSync(inside, join(fake.dataDir, 'notes'), 'junction')
    const before = everythingIn(fake.root); expect([await ask(starts()), await ask(fails())]).toEqual(['', '']); expect(everythingIn(fake.root)).toEqual(before)
  })
  test('when the data folder has no full path', async () => {
    trouble(); vi.stubEnv('SUBHERD_HOME', 'made-up-data'); for (const input of [starts(), fails()]) for (const options of [{}, { dataDir: 'made-up-data' }, { dataDir: './made-up-data' }]) expect(await answer(input, options)).toBe('')
    expect(existsSync('made-up-data')).toBe(false)
  })
  test('when the record cannot be written', async () => { trouble(); mkdirSync(fake.dataDir); writeFileSync(join(fake.dataDir, 'notes'), ''); expect(await ask(fails())).toBe(''); expect(await ask(starts())).toBe(HELLO) })
})
test('settings that say so, or say nothing about it, and a lock that somebody holds, change nothing', async () => {
  trouble(); settings('{"agentNotes":true}'); writeFileSync(join(fake.dataDir, 'settings.lock'), ''); expect(await ask(starts())).toBe(HELLO); settings('{"tokenLimit":5}'); expect(await ask(fails())).toBe(NOTE)
})

test.skipIf(!canLink)('settings behind a link count', async () => { const other = join(fake.root, 'mine.json'); writeFileSync(other, '{"agentNotes":false}'); mkdirSync(fake.dataDir); symlinkSync(other, join(fake.dataDir, 'settings.json'), 'file'); expect(await ask(starts())).toBe(''); writeFileSync(other, '{}'); expect(await ask(starts())).toBe(HELLO) })

describe('the log', () => {
  test('that is missing, a folder or empty gives no note', async () => { expect(await ask(fails())).toBe(''); writeFileSync(fake.log('a1'), ''); expect(await ask(fails())).toBe(''); mkdirSync(fake.log('a2')); expect(await ask(fails('a2'))).toBe('') })
  test.skipIf(!canLink)('that is a link gives no note', async () => { trouble(); const other = join(fake.root, 'other'); renameSync(fake.log('a1'), other); symlinkSync(other, fake.log('a1'), 'file'); expect(await ask(fails())).toBe(''); rmSync(fake.log('a1')); renameSync(other, fake.log('a1')); expect(await ask(fails())).toBe(NOTE) })
  test('that is damaged is read as far as it goes', async () => { writeFileSync(fake.log('a1'), Buffer.from([0xff, 0xfe, 0, 0x0a, 0x7b, 0x0a])); trouble(); expect(await ask(fails())).toBe(NOTE) })
  const filler = (bytes: number) => ({ type: 'attachment', text: 'x'.repeat(bytes) })
  test('counts with its last 5 MB, also when a line is cut there', async () => {
    fake.add(fake.log('a1'), user('go'), filler(3_000_000), filler(4_000_000), ...failures('1', '2')); expect(await ask(fails())).toBe(NOTE)
    fake.add(fake.log('a2'), user('go'), ...failures('1', '2'), filler(6_000_000)); expect(await ask(fails('a2'))).toBe('')
  })
})
