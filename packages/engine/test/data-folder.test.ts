import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { claudeFolders, whyRefused } from '../src/data-folder.js'
import { createEngine, Dashboard } from '../src/index.js'
import { FakeClaude, says, user } from './fake-claude.js'
import { everythingIn } from './helpers.js'

const SENTENCE = "Subherd can't start, because its data folder is Claude Code's own folder, or is in it or around it: set SUBHERD_HOME to another folder."
let home: string, claude: string
beforeEach(() => { home = realpathSync.native(mkdtempSync(join(tmpdir(), 'folders-'))); claude = join(home, '.claude'); mkdirSync(join(claude, 'projects'), { recursive: true }) })
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }) })
const link = (to: string, from: string) => symlinkSync(to, from, 'junction')
const refused = (dataDir: string, folders = [claude]) => { const why = whyRefused(dataDir, folders); if (why !== undefined) expect(why).toBe(SENTENCE); return why !== undefined }

describe.each([['there', true], ['not there yet', false]])('a Claude folder that is %s', (_, exists) => {
  beforeEach(() => { if (!exists) rmSync(claude, { recursive: true }) })
  test('is no data folder, however it is written', () => { for (const path of [claude, `${claude}/`, join(home, 'x', '..', '.claude'), `${home}/x/../.claude`, `${home}/./.claude`, relative(process.cwd(), claude)]) expect(refused(path), path).toBe(true) })
  test('nor is anything in it or around it', () => { for (const path of [join(claude, 'subherd'), join(claude, 'projects', 'a', 'b'), home, join(home, '..')]) expect(refused(path), path).toBe(true) })
  test('nor is a link to any of these', () => {
    link(home, join(home, 'to-home')); expect(refused(join(home, 'to-home'))).toBe(true); expect(refused(join(home, 'to-home', '.claude', 'x'))).toBe(true)
    link(claude, join(home, 'to-claude')); expect(refused(join(home, 'to-claude'))).toBe(true); expect(refused(join(home, 'to-claude', 'x'))).toBe(true)
  })
  test('other letters are the same folder where the system says so', () => {
    writeFileSync(join(home, 'small'), ''); const same = existsSync(join(home, 'SMALL')), other = join(home, '.CLAUDE')
    // While neither is there, nobody can tell, so it is refused.
    expect(refused(other)).toBe(same || !exists); expect(refused(join(other, 'x'))).toBe(same || !exists)
  })
  test('every other folder is fine, also with a name that begins the same', () => { for (const path of [join(home, '.subherd'), join(home, '.claude-data'), join(home, '.claud'), join(home, 'a', '.claude')]) expect(refused(path), path).toBe(false) })
})
test('a Claude folder that is a link counts by where it leads, also when nothing is there yet', () => {
  const elsewhere = join(home, 'elsewhere'); renameSync(claude, elsewhere); link(elsewhere, claude)
  for (const path of [elsewhere, join(elsewhere, 'x'), claude, join(claude, 'x')]) expect(refused(path), path).toBe(true)
  rmSync(elsewhere, { recursive: true }); for (const path of [elsewhere, join(elsewhere, 'x'), claude]) expect(refused(path), path).toBe(true); expect(refused(join(home, 'other'))).toBe(false)
})
test('links that go round in a circle end the search', () => { link(join(home, 'b'), join(home, 'a')); link(join(home, 'a'), join(home, 'b')); expect(refused(join(home, 'a'))).toBe(false) })
test("Claude Code's folders are the one that is named, the usual one and the one for plugins", () => {
  expect(claudeFolders({}, home)).toEqual([claude, claude, join(claude, 'plugins')])
  expect(claudeFolders({ CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_PLUGIN_CACHE_DIR: '~/p' }, home)).toEqual(['/c', claude, join(home, 'p')])
})

describe('what writes checks first', () => {
  let fake: FakeClaude
  beforeEach(() => { fake = new FakeClaude(); writeFileSync(join(fake.claudeDir, 'settings.json'), '{"env":{"KEY":"made up"}}'); fake.meta('a1'); fake.add(fake.log('a1'), user('go'), says('m1', { tool: 'SubagentHandback', input: { message: 'Done' } })) })
  afterEach(() => fake.remove())
  test.each(['the same', 'in it', 'around it'])('neither the dashboard nor the engine starts with a data folder that is %s, and nothing is written', async (where) => {
    const dataDir = { 'the same': fake.claudeDir, 'in it': join(fake.claudeDir, 'data'), 'around it': fake.root }[where]!, before = everythingIn(fake.root)
    const app = new Dashboard({ claudeDir: fake.claudeDir, dataDir }), engine = createEngine({ claudeDir: fake.claudeDir, dataDir })
    await expect(app.start()).rejects.toThrow(SENTENCE); await expect(engine.start()).rejects.toThrow(SENTENCE); await app.stop(); await engine.stop(); expect(everythingIn(fake.root)).toEqual(before)
  })
  test.each(['summaries', 'ratings', 'addon', 'desktop', 'notes', 'open'])('nor with a link to it as %s in the data folder', async (name) => {
    const victim = join(fake.claudeDir, 'victim'); mkdirSync(victim); mkdirSync(fake.dataDir); link(victim, join(fake.dataDir, name)); const before = everythingIn(fake.root), said = `"${name}" in its data folder is a link to Claude Code's own folder`
    const app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }), engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
    await expect(app.start()).rejects.toThrow(said); await expect(engine.start()).rejects.toThrow(said); await app.stop(); await engine.stop(); expect(everythingIn(fake.root)).toEqual(before)
  })
  test('a link to anywhere else is fine', async () => {
    const other = join(fake.root, 'other'); mkdirSync(other); mkdirSync(fake.dataDir); link(other, join(fake.dataDir, 'summaries')); const engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
    await engine.start(); await engine.stop(); expect(whyRefused(fake.dataDir, [fake.claudeDir])).toBeUndefined()
  })
  test('the usual Claude folder is safe too, when the logs are elsewhere', async () => {
    const usual = join(home, '.claude'); vi.stubEnv('HOME', home); vi.stubEnv('USERPROFILE', home); const before = everythingIn(usual)
    await expect(new Dashboard({ claudeDir: fake.claudeDir, dataDir: usual }).start()).rejects.toThrow(SENTENCE); expect(everythingIn(usual)).toEqual(before)
  })
})
