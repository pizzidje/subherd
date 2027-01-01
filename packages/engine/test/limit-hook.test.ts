import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { toBoard } from '../src/board.js'
import { createEngine } from '../src/engine.js'
import { answer } from '../src/note-hook.js'
import { stopReason } from '../src/note-text.js'
import { tokensIn } from '../src/run-tokens.js'
import { DEFAULT_SETTINGS } from '../src/settings-shape.js'
import { totalOf } from '../src/tokens.js'
import { FakeClaude, says, stoppedAtLimit, user } from './fake-claude.js'
import { everythingIn } from './helpers.js'

let fake: FakeClaude
beforeEach(() => { fake = new FakeClaude() })
afterEach(() => { fake.remove() })
const settings = (s: object) => { mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(join(fake.dataDir, 'settings.json'), JSON.stringify(s)) }
const call = (more: object = {}) => ({ session_id: 's1', transcript_path: fake.mainLog, agent_id: 'a1', agent_type: 'qa', hook_event_name: 'PostToolBatch', tool_calls: [{ tool_name: 'Bash', tool_input: { command: 'SECRET' }, tool_use_id: 't-m2', tool_response: 'SECRET' }], ...more })
const ask = (more?: object) => answer(call(more), { dataDir: fake.dataDir })
const STOP = (used: number, limit: number) => JSON.stringify({ continue: false, stopReason: stopReason(used, limit) })
/** A run that has used 120 tokens. */
const work = (id = 'a1') => fake.add(fake.log(id), user('go'), says('m1', { tool: 'Bash', output: 50 }), says('m1', { text: 'the same message again', output: 50 }), says('m2', { tool: 'Bash', output: 70 }))

describe('an agent over its limit', () => {
  beforeEach(() => { work(); settings({ tokenLimit: 100, stopAtLimit: true }) })
  test('is stopped after a call, with the reason and nothing from the log', async () => { const said = await ask(); expect(said).toBe(STOP(120, 100)); expect(said).not.toContain('SECRET'); expect(said).toContain('without asking the user') })
  test('is stopped after calls that failed or were refused, which look the same here', async () => { expect(await ask({ tool_calls: [{ tool_name: 'Bash', tool_input: {}, tool_use_id: 't-m2', tool_response: 'This command requires approval' }, { tool_name: 'Read' }] })).toBe(STOP(120, 100)) })
  test('is not told to stop where Claude Code would not listen', async () => { for (const hook_event_name of ['PostToolUseFailure', 'PostToolUse']) expect(await ask({ hook_event_name, tool_name: 'Bash', tool_input: {}, tool_use_id: 't-m2' })).toBe('') })
  test('is stopped also with the notes switched off', async () => { settings({ tokenLimit: 100, stopAtLimit: true, agentNotes: false }); expect(await ask()).toBe(STOP(120, 100)) })
  test('is stopped again when it goes on', async () => { await ask(); expect(await ask()).toBe(STOP(120, 100)) })
  test('has its own limit, which counts before the general one', async () => {
    settings({ tokenLimit: 100, agentTokenLimits: { qa: 1_000, other: 60 }, stopAtLimit: true }); expect(await ask()).toBe(''); expect(await ask({ agent_type: 'other' })).toBe(STOP(120, 60))
  })
  test('counts what shortening its conversation cost', async () => {
    settings({ tokenLimit: 150, stopAtLimit: true }); expect(await ask()).toBe(''); fake.add(fake.log('a1'), { ...says('m3', { output: 1 }), uuid: 'u1' }); fake.compact('u1', 'r1', 40); expect(await ask()).toBe(STOP(161, 150))
  })
  test('counts every kind of token, and all of its rounds', async () => {
    settings({ tokenLimit: 10_000, stopAtLimit: true }); fake.add(fake.log('a2'), user('go'), says('n1', { tool: 'Bash', input_tokens: 3_000, cached: 3_000 }), says('n2', { tool: 'SubagentHandback', input: { message: 'done' }, output: 1_000 }), user('more'), says('n3', { tool: 'Bash', cached: 2_980 }))
    expect(await ask({ agent_id: 'a2' })).toBe(''); fake.add(fake.log('a2'), says('n4', { tool: 'Bash', output: 1 })); expect(await ask({ agent_id: 'a2' })).toBe(STOP(10_001, 10_000))
  })
  test('is not stopped for a shortening that may be of the conversation it was copied from', async () => {
    settings({ tokenLimit: 150, stopAtLimit: true }); const row = { ...says('m3', { output: 1 }), uuid: 'u1' }; fake.add(fake.log('a1'), row); fake.compact('u1', 'r1', 40); expect(await ask()).toBe(STOP(161, 150))
    fake.add(fake.log('a0'), row); expect(await ask()).toBe(''); rmSync(fake.log('a0')); fake.add(fake.mainLog, row); expect(await ask()).toBe('')
    settings({ tokenLimit: 100, stopAtLimit: true }); expect(await ask()).toContain('"continue":false')
  })
  test('nothing is written anywhere', async () => { const before = everythingIn(fake.root); await ask(); expect(everythingIn(fake.root)).toEqual(before) })
})

describe('nobody is stopped', () => {
  beforeEach(() => { work() })
  test.each([[{}], [{ tokenLimit: 100 }], [{ tokenLimit: 100, stopAtLimit: false }], [{ tokenLimit: 100, stopAtLimit: 'yes' }], [{ stopAtLimit: true }], [{ tokenLimit: 120, stopAtLimit: true }], [{ tokenLimit: 'x', stopAtLimit: true }]])('with the settings %j', async (s) => { settings(s); expect(await ask()).toBe('') })
  test('in the main session, for a hand-back, or without a list of calls', async () => {
    settings({ tokenLimit: 100, stopAtLimit: true }); expect([await ask({ agent_id: undefined }), await ask({ tool_calls: [{ tool_name: 'Bash' }, { tool_name: 'SubagentHandback' }] }), await ask({ tool_calls: 'x' })]).toEqual(['', '', ''])
  })
  test('when the log is not there, is a folder or cannot be understood', async () => {
    settings({ tokenLimit: 1, stopAtLimit: true }); expect(await ask({ agent_id: 'gone' })).toBe(''); mkdirSync(fake.log('dir')); expect(await ask({ agent_id: 'dir' })).toBe('')
    writeFileSync(fake.log('odd'), 'x\n'.repeat(40)); expect(await ask({ agent_id: 'odd' })).toBe('')
  })
  test('with damaged settings', async () => { settings({}); writeFileSync(join(fake.dataDir, 'settings.json'), '{"tokenLimit":1,"stopAtLimit":true,'); expect(await ask()).toBe('') })
})

describe('the app and the hook', () => {
  const look = async () => { const engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); await engine.start(); const state = engine.getState(); await engine.stop(); const p = toBoard(state, Date.now(), { settings: { ...DEFAULT_SETTINGS, tokenLimit: 100 } }).projects[0]!; return [...p.running, ...p.finished][0]! }
  test('count the same', async () => {
    work(); fake.add(fake.log('a1'), { ...says('m3', { tool: 'SubagentHandback', input: { message: 'done' }, input_tokens: 7, cached: 900 }), uuid: 'u1' }, user('more'), says('m4', { tool: 'Bash', cached: 5_000 })); fake.compact('u1', 'r1', 40); fake.meta('a1')
    const used = await tokensIn(fake.log('a1'), fake.compactions); expect(used).toBe(120 + 10 + 907 + 10 + 5_000 + 40); expect(used).toBe(totalOf((await look()).tokens))
  })
  test('the rest of the message that was stopped, which comes after the stop, does not count as going on', async () => {
    work(); fake.add(fake.log('a1'), stoppedAtLimit('t-m2'), says('m2', { tool: 'Read', output: 70 })); fake.meta('a1', { finished: true }); expect(await look()).toMatchObject({ status: 'stopped', stoppedAtLimit: true })
  })
  test('call it stopped, also when Claude Code says it has finished, until it goes on', async () => {
    work(); fake.add(fake.log('a1'), stoppedAtLimit('t-m2')); fake.meta('a1', { finished: true }); expect(await look()).toMatchObject({ status: 'stopped', over: true, stoppedAtLimit: true, overLimit: 100 })
    fake.add(fake.log('a1'), user('go on'), says('m9', { tool: 'Bash' })); expect(await look()).toMatchObject({ status: 'working', stoppedAtLimit: false })
  })
  test("another plugin's stop is not taken for ours", async () => { work(); fake.add(fake.log('a1'), stoppedAtLimit('t-m2', 'Build failed')); fake.meta('a1'); expect(await look()).toMatchObject({ stoppedAtLimit: false }) })
})
