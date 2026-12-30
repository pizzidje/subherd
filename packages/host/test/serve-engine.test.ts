import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Dashboard, type RunDetails } from '@subherd/engine'
import { FakeClaude, says, user } from '../../engine/test/fake-claude.js'
import { everythingIn } from '../../engine/test/helpers.js'
import type { Call, FromEngine, ToEngine } from '../src/protocol.js'
import { serveEngine } from '../src/serve-engine.js'

let fake: FakeClaude, said: FromEngine[], send: (m: ToEngine) => void, nextId = 0
const start = vi.spyOn(Dashboard.prototype, 'start')
beforeEach(async () => {
  fake = new FakeClaude(); vi.stubEnv('CLAUDE_CONFIG_DIR', fake.claudeDir); vi.stubEnv('SUBHERD_HOME', fake.dataDir)
  fake.meta('a1', { agentType: 'first-agent' }); fake.add(fake.log('a1'), user('go'), says('m1', { tool: 'SubagentHandback', input: { message: 'All fixed' } }))
  said = []; await serveEngine({ send: (m) => said.push(m), onMessage: (l) => { send = l } })
})
afterEach(async () => { await Promise.all(start.mock.contexts.map((d) => (d as Dashboard).stop())); start.mockClear(); vi.unstubAllEnvs(); fake.remove() })

const last = <T extends FromEngine['type']>(type: T) => said.filter((m): m is Extract<FromEngine, { type: T }> => m.type === type).at(-1)
async function ask(method: Call['method'], ...args: unknown[]) {
  const id = nextId++; send({ id, method, args })
  return vi.waitFor(() => { const reply = said.find((m) => m.type === 'reply' && m.id === id); expect(reply).toBeDefined(); return reply as Extract<FromEngine, { type: 'reply' }> }, { timeout: 4_000, interval: 10 })
}
const card = () => last('board')!.board.projects.flatMap((p) => [...p.running, ...p.finished])[0]!

test('sends the settings and the board', () => { expect(last('settings')!.settings.hideBuiltIn).toBe(false); expect(card().agentType).toBe('first-agent') })
test('answers every call the screens may make', async () => {
  expect(((await ask('getDetails', 'a1', [])).value as RunDetails).id).toBe('a1')
  expect((await ask('getHistory')).value).toMatchObject([{ id: 'a1', agentType: 'first-agent' }])
  expect((await ask('getLessons')).value).toEqual([])
  expect(await ask('changeSettings', { tokenLimit: 7 })).not.toHaveProperty('failed'); expect(last('settings')!.settings.tokenLimit).toBe(7)
  expect(await ask('rate', 'a1', 'up')).not.toHaveProperty('failed'); expect(card().rating).toBe('up')
  expect(await ask('dismiss', 'i1', true)).not.toHaveProperty('failed'); expect(last('settings')!.settings.dismissed).toEqual(['i1'])
})
test('a call that fails is answered without the reason, which could hold text from a log', async () => {
  for (const [method, ...args] of [['rate', 'nobody', 'up'], ['rate', '', null]] as const) { const reply = await ask(method, ...args); expect(reply).toEqual({ type: 'reply', id: reply.id, failed: true }) }
  vi.spyOn(Dashboard.prototype, 'getHistory').mockImplementationOnce(() => { throw new Error('secret') })
  const reply = await ask('getHistory'); expect(reply).toEqual({ type: 'reply', id: reply.id, failed: true })
})
test("with Claude Code's own folder as the data folder it only says why it doesn't start, and answers and writes nothing", async () => {
  writeFileSync(join(fake.claudeDir, 'settings.json'), '{"env":{"KEY":"made up"}}'); vi.stubEnv('SUBHERD_HOME', fake.claudeDir); const before = everythingIn(fake.claudeDir)
  const only: FromEngine[] = []; let hear: (m: ToEngine) => void = () => {}; await serveEngine({ send: (m) => { only.push(m) }, onMessage: (l) => { hear = l } })
  hear({ id: 900, method: 'changeSettings', args: [{ tokenLimit: 7 }] }); await new Promise((r) => setTimeout(r, 300))
  expect(only).toEqual([{ type: 'refused', problem: "Subherd can't start, because its data folder is Claude Code's own folder, or is in it or around it: set SUBHERD_HOME to another folder." }]); expect(everythingIn(fake.claudeDir)).toEqual(before)
})
