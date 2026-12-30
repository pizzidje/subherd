import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addonScopes, isSwitchedOff, pluginsDirOf } from '../src/addon-state.js'
import type { Board } from '../src/board.js'
import { Dashboard } from '../src/dashboard.js'
import { FakeClaude, installPlugin, says, user } from './fake-claude.js'
import { refusalsLeft, refuse, refuseNothing, touched } from './refuse.js'

vi.mock('node:fs/promises', async (original) => { const { noting, refusing } = await import('./refuse.js'); return noting(refusing(await original())) })
vi.mock('node:fs', async (original) => (await import('./refuse.js')).noting(await original<object>()))

let fake: FakeClaude, app: Dashboard | undefined, board: Board, plugins: string
beforeEach(() => { fake = new FakeClaude(); plugins = join(fake.claudeDir, 'plugins') })
afterEach(async () => { vi.unstubAllEnvs(); refuseNothing(); await app?.stop(); app = undefined; fake.remove() })
const records = (text: string) => { mkdirSync(plugins, { recursive: true }); writeFileSync(join(plugins, 'installed_plugins.json'), text) }
const settings = (value: object | string) => writeFileSync(join(fake.claudeDir, 'settings.json'), typeof value === 'string' ? value : JSON.stringify(value))
const scopes = () => addonScopes(plugins)

test('without records there is no add-on, also in a folder that does not exist', async () => { expect(await scopes()).toEqual([]); expect(await addonScopes(join(fake.root, 'nowhere'))).toEqual([]) })
test.each(['user', 'project', 'local', 'managed'])('one installed for %s is there, with that', async (scope) => { installPlugin(fake.claudeDir, { scope }); expect(await scopes()).toEqual([scope]) })
test('one that is installed several times has all of them', async () => { records('{"version":2,"plugins":{"subherd@subherd":[{"scope":"project"},{"scope":"project"},{"scope":"user"},{"scope":3},{}]}}'); expect(await scopes()).toEqual(['project', 'user', 'unknown']) })
test('another plugin, or one of the same name from elsewhere, does not count', async () => { records(JSON.stringify({ version: 2, plugins: { 'other@subherd': [{}], 'subherd@other': [{}] } })); expect(await scopes()).toEqual([]) })
test('after it was removed it is gone, whatever is left', async () => { for (const text of ['{"version":2,"plugins":{"subherd@subherd":[]}}', '{"version":2,"plugins":{}}']) { records(text); expect(await scopes()).toEqual([]) } })
test.each(['{"vers', 'null', '[]', '{}', '{"version":9}', '{"plugins":[]}', '{"plugins":{"subherd@subherd":true}}'])('records like %s say nothing', async (text) => { records(text); expect(await scopes()).toBeUndefined() })
test('records that are in use for a moment are waited for', async () => { installPlugin(fake.claudeDir); refuse('readFile', ['installed_plugins.json'], { times: 3, code: 'EBUSY' }); expect(await scopes()).toEqual(['user']); expect(refusalsLeft()).toBe(0) })

test('whether it is switched off is one entry in the settings, and everything else is on', async () => {
  expect(await isSwitchedOff(fake.claudeDir)).toBe(false)
  for (const [value, off] of [[{ enabledPlugins: { 'subherd@subherd': false } }, true], [{ enabledPlugins: { 'subherd@subherd': true } }, false], [{ enabledPlugins: { 'other@x': false } }, false], ['{"ena', false], ['null', false], ['{"enabledPlugins":3}', false]] as const) { settings(value); expect(await isSwitchedOff(fake.claudeDir), JSON.stringify(value)).toBe(off) }
})
test("the records are beside the logs, or where Claude Code's own variable says", () => {
  expect(pluginsDirOf(fake.claudeDir, {})).toBe(plugins); expect(pluginsDirOf(fake.claudeDir, { CLAUDE_CODE_PLUGIN_CACHE_DIR: '' })).toBe(plugins); expect(pluginsDirOf(fake.claudeDir, { CLAUDE_CODE_PLUGIN_CACHE_DIR: '/elsewhere' })).toBe('/elsewhere')
  expect(pluginsDirOf(fake.claudeDir, { CLAUDE_CODE_PLUGIN_CACHE_DIR: '~/p' })).toBe(join(homedir(), 'p'))
})

const make = (more: object = { claudeDir: fake.claudeDir }) => { app = new Dashboard({ dataDir: fake.dataDir, ...more }); app.onBoard((b) => { board = b }); return app.start() }
const soon = (check: () => void) => vi.waitFor(check, { timeout: 8_000, interval: 20 })
test('the board offers the add-on until it is installed, also while the app is open, and again once it is removed', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go')); await make(); expect(board.offersAddon).toBe(true)
  installPlugin(fake.claudeDir); await soon(() => expect(board.offersAddon).toBe(false)); records('{"version":2,"plugins":{}}'); await soon(() => expect(board.offersAddon).toBe(true))
})
test.each(['user', 'project'])('one that is there for %s before the app starts is never offered, not even for a moment', async (scope) => {
  installPlugin(fake.claudeDir, { scope }); fake.meta('a1'); fake.add(fake.log('a1'), user('go')); const offered: boolean[] = []
  app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); app.onBoard((b) => { offered.push(b.offersAddon) }); await app.start(); expect(new Set(offered)).toEqual(new Set([false]))
})
test('a dashboard follows the variable for the records too', async () => {
  const elsewhere = join(fake.root, 'elsewhere'); installPlugin(fake.root, { folder: 'elsewhere' }); vi.stubEnv('CLAUDE_CONFIG_DIR', fake.claudeDir); vi.stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', elsewhere); await make({}); expect(board.offersAddon).toBe(false)
  // One that is told its folder, as in every test, never looks where the variable of this computer points.
  await app!.stop(); await make(); expect(board.offersAddon).toBe(true)
})
test('records that cannot be read at the start are looked at again, although no file changes', async () => {
  installPlugin(fake.claudeDir); refuse('readFile', ['installed_plugins.json'], { times: 11, code: 'EBUSY' }); await make(); await soon(() => expect(board.offersAddon).toBe(false))
}, 10_000)
test('a record that can never be read is tried once in a while and with growing pauses, so it holds up nothing', async () => {
  installPlugin(fake.claudeDir); fake.meta('a1'); fake.add(fake.log('a1'), user('go')); refuse('readFile', ['installed_plugins.json'], { times: 1_000, code: 'EBUSY' }); await make(); const left = refusalsLeft(); expect(1_000 - left).toBe(10)
  await new Promise((r) => setTimeout(r, 5_500)); const tries = left - refusalsLeft(); expect(tries).toBeGreaterThan(0); expect(tries).toBeLessThanOrEqual(3)
}, 15_000)
test('records that stop making sense, or cannot be read any more, change nothing', async () => {
  installPlugin(fake.claudeDir); await make(); for (const text of ['{"vers', '{"version":9}']) { records(text); await new Promise((r) => setTimeout(r, 1_300)); expect(board.offersAddon).toBe(false) }
  refuse('readFile', ['installed_plugins.json'], { times: 1_000 }); records('{"version":2,"plugins":{ }}'); await new Promise((r) => setTimeout(r, 1_300)); expect(board.offersAddon).toBe(false)
  refuseNothing(); await soon(() => expect(board.offersAddon).toBe(true))
}, 20_000)
test('a checklist that was seen once is enough, with no records at all', async () => {
  fake.meta('a1'); fake.add(fake.log('a1'), user('go'), says('m1', { text: '[[plan]] a | b' })); await make(); expect(board.offersAddon).toBe(false)
})
test("a running dashboard never opens or watches Claude Code's settings, which can hold keys", async () => {
  installPlugin(fake.claudeDir); settings({ env: { KEY: 'secret' }, enabledPlugins: { 'subherd@subherd': false } }); fake.meta('a1'); fake.add(fake.log('a1'), user('go')); touched.length = 0; await make(); const never = () => { for (const name of ['settings.json', 'settings.local.json']) expect(touched).not.toContain(join(fake.claudeDir, name)) }; never()
  // What this test writes itself doesn't count.
  settings({ env: { KEY: 'other' } }); records('{"version":9}'); touched.length = 0
  await app!.getHistory(); await new Promise((r) => setTimeout(r, 1_500)); expect(touched).toContain(join(plugins, 'installed_plugins.json')); never()
}, 10_000)
test('looking writes nothing into the Claude folder', async () => {
  installPlugin(fake.claudeDir); const look = () => (readdirSync(fake.claudeDir, { recursive: true }) as string[]).sort().map((f) => { const { ino, mtimeMs, size } = statSync(join(fake.claudeDir, f)); return [f, ino, mtimeMs, size] })
  const before = look(); await make(); await app!.stop(); expect(look()).toEqual(before); rmSync(fake.dataDir, { recursive: true, force: true })
})
