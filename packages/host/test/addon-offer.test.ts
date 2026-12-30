import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { copyAddon } from '../../addon/copy.mjs'
import { everythingIn } from '../../engine/test/helpers.js'
import { after, refuse, refuseNothing } from '../../engine/test/refuse.js'
import { installCommand } from '../src/addon.js'
import { keepOffering, offerAddon } from '../src/addon-offer.js'

vi.mock('node:fs/promises', async (original) => (await import('../../engine/test/refuse.js')).refusing(await original()))

const project = join(import.meta.dirname, '../../..')
let dir: string, dataDir: string, source: string
const built = mkdtempSync(join(tmpdir(), 'built-'))
beforeAll(() => copyAddon(built), 60_000)
afterAll(() => rmSync(built, { recursive: true, force: true }))
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'offer-')); dataDir = join(dir, 'data'); source = join(dir, 'app', 'addon'); cpSync(join(built, 'addon'), source, { recursive: true }) })
afterEach(() => { refuseNothing(); rmSync(dir, { recursive: true, force: true }) })
const placed = () => existsSync(join(dataDir, 'addon', '.claude-plugin', 'plugin.json'))

test.each(['darwin', 'linux', 'win32'] as const)('on %s the command installs from the data folder, and needs neither npm nor the place of the app', async (platform) => {
  const { command, problem } = await offerAddon({ source, dataDir, platform })
  expect(command).toContain(join(dataDir, 'addon')); expect(command).not.toMatch(/npm/); for (const place of [project, source]) expect(command).not.toContain(place)
  expect(problem).toBeUndefined(); expect(placed()).toBe(true)
})
test.each([['a full disk', 'ENOSPC', () => 'The disk is full.'], ['a locked folder', 'EACCES', () => `The folder ${dataDir} can't be written to.`]])('%s is a problem in plain words, and no error', async (_, code, why) => {
  refuse('rename', ['plugin.json'], { code, times: Infinity }); const { command, problem } = await offerAddon({ source, dataDir, platform: 'linux' })
  expect(problem).toBe(`The add-on could not be prepared. ${why()}`); expect(command).toContain('claude plugin install')
})
test('an app without its add-on says so as well', async () => { expect((await offerAddon({ source: join(dir, 'nowhere'), dataDir, platform: 'linux' })).problem).toBe('The add-on could not be prepared. Copying it failed.') })
test('it is prepared once, and after a failure again at the next look', async () => {
  const told: (string | undefined)[] = [], { look } = keepOffering({ source, dataDir, platform: 'linux', again: 'Look again.' }, (problem) => { told.push(problem) })
  refuse('rename', ['plugin.json'], { code: 'ENOSPC' }); look(); look(); await vi.waitFor(() => expect(told).toEqual(['The add-on could not be prepared. The disk is full. Look again.'])); expect(placed()).toBe(false)
  look(); await vi.waitFor(() => expect(told.at(-1)).toBeUndefined()); expect(placed()).toBe(true); rmSync(dataDir, { recursive: true }); look(); await new Promise((r) => setTimeout(r, 50)); expect(told).toHaveLength(2); expect(placed()).toBe(false)
})
test('the command names a data folder in full', async () => {
  const { command, problem } = await offerAddon({ source, dataDir: relative(process.cwd(), dataDir), platform: process.platform }); expect(problem).toBeUndefined(); expect(command).toBe(installCommand(join(dataDir, 'addon'), process.platform)); expect(placed()).toBe(true)
})
test('an add-on that is in use stays as it is: nobody waits for it, the reason comes later, and the next look tries again', async () => {
  const told: (string | undefined)[] = [], { look } = keepOffering({ source, dataDir, platform: 'linux', again: 'Look again.' }, (problem) => { told.push(problem) }), manifest = join(dataDir, 'addon', '.claude-plugin', 'plugin.json')
  mkdirSync(join(manifest, '..'), { recursive: true }); writeFileSync(manifest, '{"version":"99.0.0"}'); refuse('readFile', ['data', 'addon', '.claude-plugin', 'plugin.json'], { code: 'EBUSY', times: Infinity })
  look(); let turns = 0; const others = setInterval(() => { turns++ }, 10); await vi.waitFor(() => expect(told).toEqual(["The add-on could not be prepared. The one that is there is in use, or can't be read. Look again."]), 5_000); clearInterval(others)
  // The wait of about half a second left the app free for other things.
  expect(turns).toBeGreaterThan(5); expect(readFileSync(manifest, 'utf8')).toBe('{"version":"99.0.0"}'); refuseNothing(); look(); await vi.waitFor(() => expect(told).toHaveLength(2)); expect(told[1]).toBeUndefined(); expect(readFileSync(manifest, 'utf8')).toBe('{"version":"99.0.0"}')
}, 10_000)
test('an app that goes can wait until the add-on is in its place, and has nothing to wait for before or after', async () => {
  const told: (string | undefined)[] = [], addon = keepOffering({ source, dataDir, platform: 'linux', again: 'Look again.' }, (problem) => { told.push(problem) }), lock = join(dataDir, 'addon.lock')
  expect(addon.finish()).toBeUndefined(); mkdirSync(dataDir); writeFileSync(lock, ''); addon.look(); const finished = addon.finish(); expect(finished).toBeDefined(); rmSync(lock)
  expect(await finished).toBe(true); expect(placed()).toBe(true); expect(existsSync(lock)).toBe(false); expect(told).toEqual([undefined]); expect(addon.finish()).toBeUndefined()
})
test('an app that goes waits 3 seconds at most', async () => {
  after('readFile', ['app', 'addon', '.claude-plugin', 'plugin.json'], () => new Promise(() => {})); const { look, finish } = keepOffering({ source, dataDir, platform: 'linux', again: 'Look again.' }, () => {}), from = Date.now()
  look(); expect(await finish()).toBe(false); expect(Date.now() - from).toBeGreaterThan(2_900); expect(placed()).toBe(false)
}, 10_000)
test("nothing is placed in Claude Code's own folder", async () => {
  const claude = join(dir, 'claude'); mkdirSync(claude); writeFileSync(join(claude, 'settings.json'), '{}'); vi.stubEnv('CLAUDE_CONFIG_DIR', claude); const before = everythingIn(claude)
  for (const folder of [claude, join(claude, 'x'), dir]) expect((await offerAddon({ source, dataDir: folder, platform: 'linux' })).problem).toBe("Subherd can't start, because its data folder is Claude Code's own folder, or is in it or around it: set SUBHERD_HOME to another folder.")
  vi.unstubAllEnvs(); expect(everythingIn(claude)).toEqual(before); expect(existsSync(join(dir, 'addon'))).toBe(false)
})
