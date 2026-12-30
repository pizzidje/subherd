import { execFileSync } from 'node:child_process'
import { closeSync, constants, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { copyAddon } from '../../addon/copy.mjs'
import { expectMode } from '../../engine/test/helpers.js'
import { after, refusalsLeft, refuse, refuseNothing } from '../../engine/test/refuse.js'
import { addonCommands, installCommand, placeAddon, removeCommand, whyNotPlaced } from '../src/addon.js'
import { claudeWithPlugins, fakeClaude, isWindows, ODD, TROUBLE, type, typeAsShown } from './fake-command.js'

vi.mock('node:fs/promises', async (original) => (await import('../../engine/test/refuse.js')).refusing(await original()))

let dir: string, source: string, data: string
/** The add-on as an app has it among its files. */
const built = mkdtempSync(join(tmpdir(), 'built-')), real = join(built, 'addon')
beforeAll(() => copyAddon(built), 60_000)
afterAll(() => rmSync(built, { recursive: true, force: true }))
const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
const version = (v: string) => put(join(source, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'subherd', version: v }))
const files = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(folder.length + 1)).sort()
const placed = (...path: string[]) => readFileSync(join(data, 'addon', ...path), 'utf8')
beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'addon-'))); source = join(dir, 'source'); data = join(dir, 'data')
  version('0.9.0'); put(join(source, '.claude-plugin', 'marketplace.json'), '{}'); put(join(source, 'hooks', 'hooks.json'), 'old hooks'); put(join(source, 'skills', 'open', 'SKILL.md'), 'old skill'); put(join(source, 'skills', 'gone', 'SKILL.md'), 'gone'); put(join(source, 'app', 'main.js'), 'old app'); put(join(source, 'open.mjs'), 'old first file')
  put(join(source, 'setup.mjs'), 'not needed'); put(join(source, 'test', 'a.test.ts'), 'not needed')
})
afterEach(() => { refuseNothing(); rmSync(dir, { recursive: true, force: true }) })
/** An add-on whose files all hold its version, and one file that only this version has. */
const release = (v: string) => {
  const folder = join(dir, `release-${v}`); put(join(folder, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: v }))
  for (const path of [['.claude-plugin', 'marketplace.json'], ['hooks', 'hooks.json'], ['hooks', 'checklist.json'], ['app', 'main.js'], ['app', `only-${v}.js`], ['open.mjs'], ['skills', 'open', 'SKILL.md'], ['skills', `only-${v}`, 'SKILL.md']]) put(join(folder, ...path), v)
  return folder
}
/** The version that is placed, after checking that every file is of that version and none is missing or left over. */
const placedVersion = () => {
  const { version: v } = JSON.parse(placed('.claude-plugin', 'plugin.json')) as { version: string }, all = files(join(data, 'addon')); expect(all).toEqual(files(join(dir, `release-${v}`)))
  for (const f of all) expect(placed(f), f).toBe(readFileSync(join(dir, `release-${v}`, f), 'utf8'))
  return v
}

test('copies what Claude Code needs and nothing else, for this user only', async () => {
  expect(await placeAddon(source, data)).toBe(join(data, 'addon'))
  expect(files(join(data, 'addon'))).toEqual([join('.claude-plugin', 'marketplace.json'), join('.claude-plugin', 'plugin.json'), join('app', 'main.js'), join('hooks', 'hooks.json'), 'open.mjs', join('skills', 'gone', 'SKILL.md'), join('skills', 'open', 'SKILL.md')])
  expect(placed('skills', 'open', 'SKILL.md')).toBe('old skill'); expectMode(join(data, 'addon'), 0o700); expectMode(join(data, 'addon', 'hooks'), 0o700); expectMode(join(data, 'addon', 'hooks', 'hooks.json'), 0o600)
})
test.skipIf(isWindows)('a pipe where a file of it should be is replaced, and nobody waits for it', async () => {
  for (const path of [join('.claude-plugin', 'plugin.json'), join('app', 'main.js')]) {
    await placeAddon(source, data); const pipe = join(data, 'addon', path); rmSync(pipe); execFileSync('mkfifo', [pipe])
    const end = setTimeout(() => closeSync(openSync(pipe, constants.O_RDWR | constants.O_NONBLOCK)), 3_000), from = performance.now(); await placeAddon(source, data).finally(() => clearTimeout(end)); expect(performance.now() - from).toBeLessThan(2_500); expect(statSync(pipe).isFile()).toBe(true)
  }
}, 20_000)
test('writes nothing when this version is already there, or a newer one', async () => {
  await placeAddon(source, data); const stamps = () => files(join(data, 'addon')).map((f) => { const { ino, mtimeMs } = statSync(join(data, 'addon', f)); return [f, ino, mtimeMs] }), before = stamps()
  expect(await placeAddon(source, data)).toBe(join(data, 'addon')); expect(stamps()).toEqual(before)
  put(join(source, 'hooks', 'hooks.json'), 'other hooks'); version('0.8.12'); await placeAddon(source, data); expect(stamps()).toEqual(before)
})
test('replaces another build of the same version, which only happens before a release', async () => {
  await placeAddon(source, data); put(join(source, 'app', 'main.js'), 'another app'); await placeAddon(source, data); expect(placed('app', 'main.js')).toBe('another app')
  rmSync(join(data, 'addon', 'open.mjs')); await placeAddon(source, data); expect(placed('open.mjs')).toBe('old first file')
})
test('the add-on from before the app was in it has the same version, and is replaced all the same', async () => {
  const { version: now } = JSON.parse(readFileSync(join(real, '.claude-plugin', 'plugin.json'), 'utf8')) as { version: string }
  for (const [path, text] of [['.claude-plugin/plugin.json', JSON.stringify({ name: 'subherd', version: now })], ['.claude-plugin/marketplace.json', '{}'], ['hooks/hooks.json', 'old'], ['skills/open/SKILL.md', 'old']] as const) put(join(data, 'addon', path), text)
  await placeAddon(real, data); expect(files(join(data, 'addon'))).toEqual(files(real)); expect(placed('skills', 'open', 'SKILL.md')).toBe(readFileSync(join(real, 'skills', 'open', 'SKILL.md'), 'utf8'))
})
test('two sources of the same version that differ only in files one of them lacks settle on the fuller one', async () => {
  const fuller = join(data, '../fuller'); cpSync(source, fuller, { recursive: true }); put(join(fuller, '.claude-plugin', 'icon.png'), 'a picture')
  await placeAddon(source, data); await placeAddon(fuller, data); await placeAddon(source, data); expect(placed('.claude-plugin', 'icon.png')).toBe('a picture')
})
test('one of the same version that cannot be compared stays as it is', async () => {
  await placeAddon(source, data); put(join(source, 'hooks', 'hooks.json'), 'other hooks'); refuse('readFile', ['data', 'addon', 'hooks', 'hooks.json'], { times: 1_000 }); expect(await placeAddon(source, data)).toBe(join(data, 'addon')); refuseNothing(); expect(placed('hooks', 'hooks.json')).toBe('old hooks')
  rmSync(join(source, 'app'), { recursive: true }); expect(await placeAddon(source, data)).toBe(join(data, 'addon')); expect(placed('app', 'main.js')).toBe('old app')
})
test('replaces an older version, with what it no longer has', async () => {
  await placeAddon(source, data); version('0.10.0'); put(join(source, 'hooks', 'hooks.json'), 'new hooks'); rmSync(join(source, 'skills', 'gone'), { recursive: true })
  await placeAddon(source, data); expect(placed('hooks', 'hooks.json')).toBe('new hooks'); expect(existsSync(join(data, 'addon', 'skills', 'gone'))).toBe(false); expect(JSON.parse(placed('.claude-plugin', 'plugin.json')).version).toBe('0.10.0')
})
test('a copy that was cut off or damaged is made again', async () => {
  await placeAddon(source, data); put(join(data, 'addon', 'hooks', 'hooks.json'), 'half')
  for (const damage of [() => rmSync(join(data, 'addon', '.claude-plugin', 'plugin.json')), () => put(join(data, 'addon', '.claude-plugin', 'plugin.json'), '{"vers'), () => put(join(data, 'addon', '.claude-plugin', 'plugin.json'), '{"version":1}')]) {
    put(join(data, 'addon', 'hooks', 'hooks.json'), 'half'); damage(); await placeAddon(source, data); expect(placed('hooks', 'hooks.json')).toBe('old hooks')
  }
})
test('leftovers go even when the old copy has only some of the parts', async () => {
  put(join(data, 'addon', 'hooks', 'gone.json'), 'gone'); await placeAddon(source, data); expect(existsSync(join(data, 'addon', 'hooks', 'gone.json'))).toBe(false); expect(placed('hooks', 'hooks.json')).toBe('old hooks')
})
test.each(['0.2.0', '0.3.0'])('an upgrade that was cut off is completed by the next start of %s', async (next) => {
  const older = release('0.2.0'), newer = release('0.3.0')
  for (const path of [['hooks', 'checklist.json'], ['addon', 'open.mjs'], ['app', 'main.js'], ['skills', 'open', 'SKILL.md'], ['.claude-plugin', 'plugin.json']]) {
    rmSync(data, { recursive: true, force: true }); await placeAddon(older, data); refuse('rename', path); await expect(placeAddon(newer, data)).rejects.toThrow('refused')
    await placeAddon(join(dir, `release-${next}`), data); expect(placedVersion()).toBe(next)
  }
})
test('an add-on that cannot be read leaves the old one as it was', async () => {
  const older = release('0.2.0'), newer = release('0.3.0'); await placeAddon(older, data); refuse('readFile', ['release-0.3.0', 'skills', 'open', 'SKILL.md']); await expect(placeAddon(newer, data)).rejects.toThrow('refused'); expect(placedVersion()).toBe('0.2.0')
})
const MANIFEST = ['data', 'addon', '.claude-plugin', 'plugin.json']
test.each(['EBUSY', 'EPERM', 'EACCES', 'EIO'])('a newer add-on whose version cannot be read (%s) is not replaced by an older one', async (code) => {
  const older = release('0.2.0'), newer = release('0.3.0'); await placeAddon(newer, data); refuse('readFile', MANIFEST, { times: 1_000, code })
  const why = await placeAddon(older, data).then(() => 'placed', (e) => whyNotPlaced(e, data)); refuseNothing(); expect(why).toBe('The one that is there is in use, or can\'t be read.'); expect(placedVersion()).toBe('0.3.0')
}, 20_000)
test('one that is in use for a moment only is waited for', async () => {
  const older = release('0.2.0'), newer = release('0.3.0'); await placeAddon(newer, data); refuse('readFile', MANIFEST, { times: 3, code: 'EBUSY' }); expect(await placeAddon(older, data)).toBe(join(data, 'addon')); expect(refusalsLeft()).toBe(0); expect(placedVersion()).toBe('0.3.0')
})
test('one that comes into use while the lock is taken is not replaced either', async () => {
  const older = release('0.2.0'), newer = release('0.3.0'); await placeAddon(older, data); after('readFile', MANIFEST, async () => { refuse('readFile', MANIFEST, { times: 1_000, code: 'EBUSY' }) })
  await expect(placeAddon(newer, data)).rejects.toThrow(); refuseNothing(); expect(placedVersion()).toBe('0.2.0')
}, 20_000)
/** What happens when a computer sleeps in the middle of the work: another copy takes the lock for a forgotten one, and does its own. */
const takenOver = (by: string) => async () => { rmSync(join(data, 'addon.lock')); await placeAddon(by, data) }
test.each([['before anything is changed', 'readFile', ['release-0.2.0', '.claude-plugin', 'plugin.json']], ...[['hooks', 'hooks.json'], ['hooks', 'checklist.json'], ['app', 'only-0.2.0.js'], ['open.mjs'], ['skills', 'open', 'SKILL.md'], ['skills', 'only-0.2.0', 'SKILL.md']].map((path) => [`after ${path.join('/')}`, 'rename', ['addon', ...path]])] as [string, 'readFile' | 'rename', string[]][])('a copy that lost its lock %s writes nothing more over what a newer one placed', async (_, action, end) => {
  const oldest = release('0.1.0'), older = release('0.2.0'), newer = release('0.3.0'); await placeAddon(oldest, data)
  // The first look at the source is only for its version.
  if (action === 'readFile') after(action, end, async () => { after(action, end, takenOver(newer)) }); else after(action, end, takenOver(newer))
  expect(await placeAddon(older, data)).toBe(join(data, 'addon')); expect(placedVersion()).toBe('0.3.0')
})
test('two versions started at the same moment never leave a mixture, and the newer one wins', async () => {
  const older = release('0.2.0'), newer = release('0.3.0')
  for (let i = 0; i < 30; i++) {
    rmSync(data, { recursive: true, force: true }); await Promise.all((i % 2 ? [older, newer] : [newer, older]).map((source) => placeAddon(source, data))); placedVersion()
    await placeAddon(newer, data); expect(placedVersion()).toBe('0.3.0')
  }
}, 20_000)
test('unfinished files of a copy that was cut off go with the next version', async () => {
  await placeAddon(release('0.2.0'), data); put(join(data, 'addon', 'hooks', 'hooks.json.1.tmp'), 'half'); await placeAddon(release('0.3.0'), data); expect(placedVersion()).toBe('0.3.0')
})
test.each([['1.0.0-beta.1', '1.0.0'], ['1.0.0-beta.2', '1.0.0-beta.10'], ['1.0.0', '1.0.1-beta.1'], ['0.9.0', '0.10.0']])('%s is older than %s', async (older, newer) => {
  await placeAddon(release(older), data); await placeAddon(release(newer), data); expect(placedVersion()).toBe(newer); await placeAddon(join(dir, `release-${older}`), data); expect(placedVersion()).toBe(newer)
})
test('several windows can do this at the same time', async () => {
  await placeAddon(source, data); version('1.0.0'); put(join(source, 'hooks', 'hooks.json'), 'new hooks'); rmSync(join(source, 'skills', 'gone'), { recursive: true })
  await Promise.all(Array.from({ length: 8 }, () => placeAddon(source, data)))
  expect(files(join(data, 'addon'))).toEqual([join('.claude-plugin', 'marketplace.json'), join('.claude-plugin', 'plugin.json'), join('app', 'main.js'), join('hooks', 'hooks.json'), 'open.mjs', join('skills', 'open', 'SKILL.md')]); expect(placed('hooks', 'hooks.json')).toBe('new hooks')
})
test('the real add-on can be placed', async () => {
  await placeAddon(real, data); expect(JSON.parse(placed('.claude-plugin', 'marketplace.json')).plugins[0].source).toBe('./'); expect(placed('skills', 'open', 'SKILL.md')).toContain('open.mjs')
})
test.each([['ENOSPC', 'The disk is full.'], ['EDQUOT', 'The disk is full.'], ['EACCES', "The folder /my data can't be written to."], ['EPERM', "The folder /my data can't be written to."], ['EROFS', "The folder /my data can't be written to."], ['EIO', 'Copying it failed.'], [undefined, 'Copying it failed.']])('an error with the code %s has plain words, without the error itself', (code, words) => {
  expect(whyNotPlaced(Object.assign(new Error('/Users/somebody/secret'), { code }), '/my data')).toBe(words)
})
test('a full disk is told from other reasons', async () => { refuse('rename', ['hooks.json'], { code: 'ENOSPC' }); expect(await placeAddon(source, data).then(() => 'placed', (e) => whyNotPlaced(e, data))).toBe('The disk is full.') })
test('while another copy of the app prepares it, that is the reason', async () => {
  put(join(data, 'addon.lock'), ''); expect(await placeAddon(source, data).then(() => 'placed', (e) => whyNotPlaced(e, data))).toBe('Another copy of the app is preparing it.'); expect(existsSync(join(data, 'addon'))).toBe(false)
})
test('it is no failure when another copy has placed it in the meantime', async () => {
  put(join(data, 'addon.lock'), ''); const mine = placeAddon(source, data); await placeAddon(source, join(dir, 'other')); cpSync(join(dir, 'other', 'addon'), join(data, 'addon'), { recursive: true }); expect(await mine).toBe(join(data, 'addon'))
})
test('a data folder that is a file is not taken for another copy', async () => { writeFileSync(data, ''); expect(await placeAddon(source, data).then(() => 'placed', (e) => whyNotPlaced(e, data))).toBe('Copying it failed.') })
test('an add-on from before the app was in it is replaced as a whole, so that everybody who has it gets `/subherd:open`', async () => {
  for (const [path, text] of [['.claude-plugin/plugin.json', '{"name":"subherd","version":"0.0.9"}'], ['.claude-plugin/marketplace.json', '{}'], ['hooks/hooks.json', 'old'], ['skills/open/SKILL.md', 'old']] as const) put(join(data, 'addon', path), text)
  await placeAddon(real, data); expect(files(join(data, 'addon'))).toEqual(files(real)); for (const part of [['open.mjs'], ['app', 'start.js'], ['skills', 'open', 'SKILL.md']]) expect(existsSync(join(data, 'addon', ...part))).toBe(true)
})
test.each([['app'], ['open.mjs'], ['skills'], ['hooks']])('an add-on without %s is not placed, and the old one stays', async (part) => {
  await placeAddon(release('0.2.0'), data); const broken = release('0.3.0'); rmSync(join(broken, part), { recursive: true }); await expect(placeAddon(broken, data)).rejects.toThrow(); expect(placedVersion()).toBe('0.2.0')
})
test('the app that is started from the placed add-on finds it in place, and changes nothing', async () => {
  await placeAddon(real, data); const before = files(join(data, 'addon')).map((f) => statSync(join(data, 'addon', f)).ino); expect(await placeAddon(join(data, 'addon'), data)).toBe(join(data, 'addon')); expect(files(join(data, 'addon')).map((f) => statSync(join(data, 'addon', f)).ino)).toEqual(before)
})
test('fails when there is no add-on to copy', async () => { await expect(placeAddon(join(dir, 'nowhere'), data)).rejects.toThrow(); expect(existsSync(data)).toBe(false) })

test('the command names the folder and the add-on', () => {
  expect(installCommand("/home/a b/it's/addon", 'linux')).toBe("claude plugin marketplace add '/home/a b/it'\\''s/addon' && claude plugin install subherd@subherd")
  expect(installCommand('/r/addon', 'darwin')).toBe("claude plugin marketplace add '/r/addon' && claude plugin install subherd@subherd")
  expect(installCommand('C:\\A & B\\100%\\addon', 'win32')).toBe('claude plugin marketplace add "C:\\A & B\\100%\\addon"\nclaude plugin install subherd@subherd')
})
test('typed in a terminal, it installs from the folder whatever that is called', async () => {
  const seen = join(dir, 'seen'), folder = join(dir, ODD, 'addon'), bin = fakeClaude(dir, '', `fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(args) + '\\n')`)
  for (const line of installCommand(folder, process.platform).split('\n')) expect((await type(line, bin)).code).toBe(0)
  expect(readFileSync(seen, 'utf8').trim().split('\n').map((l) => JSON.parse(l))).toEqual([['plugin', 'marketplace', 'add', folder], ['plugin', 'install', 'subherd@subherd']])
})
test('a folder name that PowerShell would read as more than text is quoted for PowerShell', () => {
  const add = (folder: string) => installCommand(folder, 'win32').split('\n')[0]
  expect(add("C:\\José's $data\\addon")).toBe("claude plugin marketplace add 'C:\\José''s $data\\addon'"); expect(add('C:\\a`b')).toBe("claude plugin marketplace add 'C:\\a`b'")
  // PowerShell takes curly quotes for straight ones.
  expect(add('C:\\José’s $data')).toBe("claude plugin marketplace add 'C:\\José’’s $data'"); expect(add('C:\\“b”')).toBe("claude plugin marketplace add 'C:\\“b”'")
  // Everything else also works in the Command Prompt.
  expect(add("C:\\José's data")).toBe('claude plugin marketplace add "C:\\José\'s data"')
})
test('the command to remove it takes away the add-on and where it came from', () => {
  for (const platform of ['linux', 'darwin'] as const) expect(removeCommand(platform)).toBe('claude plugin uninstall subherd@subherd; claude plugin marketplace remove subherd')
  expect(removeCommand('win32')).toBe('claude plugin uninstall subherd@subherd\nclaude plugin marketplace remove subherd')
})
test('installs, works without the app, and goes again, from a folder with trouble in its name', async () => {
  const claude = claudeWithPlugins(dir), mine = join(dir, 'app'), folder = join(dir, TROUBLE, 'addon'), told = async () => (await type('claude start-agent', claude.bin)).out
  cpSync(real, mine, { recursive: true }); await placeAddon(mine, join(dir, TROUBLE)); rmSync(mine, { recursive: true })
  expect((await typeAsShown(installCommand(folder, process.platform), claude.bin)).code).toBe(0); expect(claude.state()).toEqual({ sources: { subherd: folder }, plugins: ['subherd@subherd'] }); expect(await told()).toContain('[[plan]]')
  expect((await typeAsShown(removeCommand(process.platform), claude.bin)).code).toBe(0); expect(claude.state()).toEqual({ sources: {}, plugins: [] }); expect(await told()).toBe('')
}, 60_000)
test('removing goes on when the add-on is gone already and only its source is left', async () => {
  const claude = claudeWithPlugins(dir), folder = join(dir, 'data', 'addon'); await placeAddon(real, join(dir, 'data'))
  await typeAsShown(installCommand(folder, process.platform), claude.bin); expect((await type('claude plugin uninstall subherd@subherd', claude.bin)).code).toBe(0); expect(claude.state()).toEqual({ sources: { subherd: folder }, plugins: [] })
  await typeAsShown(removeCommand(process.platform), claude.bin); expect(claude.state()).toEqual({ sources: {}, plugins: [] })
}, 60_000)
test.skipIf(isWindows)('installing stops when the first step fails', async () => {
  // The second step alone would work here, from a source of before.
  const claude = claudeWithPlugins(dir), old = join(dir, 'data', 'addon'); await placeAddon(real, join(dir, 'data')); await type(`claude plugin marketplace add '${old}'`, claude.bin)
  expect((await typeAsShown(installCommand(join(dir, 'nowhere'), process.platform), claude.bin)).code).not.toBe(0); expect(claude.state()).toEqual({ sources: { subherd: old }, plugins: [] })
})
test('all there is to type for a data folder comes together, with where to type it', () => {
  const { platform } = process; expect(addonCommands(dir, platform)).toEqual({ addonCommand: installCommand(join(dir, 'addon'), platform), removeCommand: removeCommand(platform), typeIn: isWindows ? 'PowerShell' : 'a terminal' })
  expect(['darwin', 'linux', 'win32'].map((p) => addonCommands(dir, p as NodeJS.Platform).typeIn)).toEqual(['a terminal', 'a terminal', 'PowerShell'])
})
test('a data folder given from the current one is named in full: Claude Code would take two words with a slash for a place on GitHub', () => {
  expect(addonCommands('data', process.platform)).toEqual(addonCommands(join(process.cwd(), 'data'), process.platform)); expect(addonCommands('data', process.platform).addonCommand).toContain(join(process.cwd(), 'data', 'addon'))
})
test.runIf(isWindows)('both commands also work in the Command Prompt, line by line', async () => {
  const claude = claudeWithPlugins(dir), data = join(dir, "José's data"); await placeAddon(real, data)
  for (const line of [...installCommand(join(data, 'addon'), 'win32').split('\n'), ...removeCommand('win32').split('\n')]) expect((await type(line, claude.bin)).code, line).toBe(0)
  expect(claude.state()).toEqual({ sources: {}, plugins: [] })
}, 60_000)
