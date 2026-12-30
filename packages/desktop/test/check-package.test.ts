import { createPackageWithOptions, getRawHeader, listPackage, statFile, uncacheAll } from '@electron/asar'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { buildParts } from '../../addon/copy.mjs'
import { listProblems, readSignature, readWords, signatureLine, signatureProblems } from '../../../scripts/check-package.mjs'

const addon = mkdtempSync(join(tmpdir(), 'addon-')), made: string[] = []
/** The whole add-on: what stands in the project, and what is built into it. */
const PARTS = ['.claude-plugin/marketplace.json', '.claude-plugin/plugin.json', 'app/main.js', 'app/note.js', 'app/open.js', 'app/package.json', 'app/start.js', 'hooks/checklist.json', 'hooks/hooks.json', 'open.mjs', 'skills/open/SKILL.md']
beforeAll(() => buildParts(addon), 60_000)
afterAll(() => rmSync(addon, { recursive: true, force: true, maxRetries: 5 }))
afterEach(() => { uncacheAll(); for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })

const { linux: { executableName } } = JSON.parse(readFileSync(join(import.meta.dirname, '../electron-builder.json'), 'utf8'))
/** What Electron itself writes before its fuses. In two parts, because it looks like a key. */
const MARK = ['dL7pKGdnNz796Pbb', 'jQWNKmHXBZaB9tsX'].join('')
/** What electron looks like to the tool that reads its fuses: a mark, a version, how many there are, and each of them. */
const program = (fuses: string) => Buffer.concat([Buffer.from('xx'), Buffer.from(MARK), Buffer.from([1, fuses.length]), Buffer.from(fuses), Buffer.from('xx')])
const CLOSED = '00001100'
/** @electron/asar says that it is done while the end of the file is still being written. */
async function isWritten(archive: string) {
  const packed = listPackage(archive, { isPack: false }).map((path) => statFile(archive, path.slice(1))).filter((f) => 'size' in f && !f.unpacked) as { size: number }[]
  const size = 8 + getRawHeader(archive).headerSize + packed.reduce((sum, f) => sum + f.size, 0); await vi.waitFor(() => expect(statSync(archive).size).toBe(size), { interval: 2 })
}
type Files = Record<string, string | undefined>
interface Changes { built?: Files; rebuild?: boolean; platform?: 'mac' | 'win' | 'linux'; packed?: Files; beside?: Files; project?: Files; fuses?: string; unpack?: string }

/** A made-up packed app and the project that it comes from. `undefined` leaves a file out. */
async function app({ platform = 'mac', packed = {}, beside = {}, project = {}, fuses = CLOSED, built, rebuild, unpack = '**/dist/addon/{**,.claude-plugin/**}' }: Changes = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'packed-')); made.push(dir)
  const put = (folder: string, files: Files) => { for (const [path, text] of Object.entries(files)) if (text !== undefined) { mkdirSync(dirname(join(folder, path)), { recursive: true }); writeFileSync(join(folder, path), text) } }
  const root = join(dir, 'project'), source = join(dir, 'source'), folder = join(dir, platform === 'mac' ? 'Subherd.app' : 'app'), resources = join(folder, platform === 'mac' ? 'Contents/Resources' : 'resources')
  mkdirSync(root); put(root, { LICENSE: 'You may use it.', 'THIRD-PARTY.md': 'Others made this.', ...project })
  put(source, { 'package.json': '{"name":"subherd","main":"dist/main.js"}', 'dist/main.js': 'start()', 'dist/engine-process.js': 'read()', 'dist/preload.cjs': 'connect()', 'dist/ui/index.html': '<p>', ...packed })
  cpSync(addon, join(source, 'dist/addon'), { recursive: true })
  mkdirSync(resources, { recursive: true }); await createPackageWithOptions(source, join(resources, 'app.asar'), { dot: true, unpack }); await isWritten(join(resources, 'app.asar'))
  const locales = platform === 'mac' ? { 'Contents/Resources/en.lproj/x': '' } : { 'locales/en-US.pak': '' }, texts = { 'LICENSE.electron.txt': 'MIT', 'LICENSES.chromium.html': '<p>' }
  put(folder, { ...locales, ...Object.fromEntries(Object.entries(texts).map(([name, text]) => [platform === 'mac' ? `Contents/Resources/${name}` : name, text])) })
  put(resources, { LICENSE: 'You may use it.', 'THIRD-PARTY.md': 'Others made this.' }); put(folder, beside); for (const [path, text] of Object.entries(beside)) if (text === undefined) rmSync(join(folder, path), { recursive: true })
  const file = join(folder, { mac: 'Contents/Frameworks/Electron Framework.framework/Electron Framework', win: 'Subherd.exe', linux: executableName }[platform]); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, program(fuses))
  // What was built, for those who compare with it: the same as what is packed, with these changes.
  const dist = join(dir, 'built')
  if (built) { cpSync(join(source, 'dist'), dist, { recursive: true }); put(root, { 'packages/desktop/package.json': '{"main":"dist/main.js"}' }); for (const [path, text] of Object.entries(built)) if (text === undefined) rmSync(join(dist, path)); else put(dist, { [path]: text }) }
  return { problems: await listProblems(folder, { platform, root, ...(built ? { dist, rebuild } : {}) }), root }
}

test.each(['mac', 'win', 'linux'] as const)('an app for %s with everything in its place has no problems', async (platform) => { expect((await app({ platform })).problems).toEqual([]) })

test('only what is built is in the app', async () => {
  expect((await app({ packed: { 'src/main.ts': '', 'node_modules/x/index.js': '' } })).problems).toEqual(['app.asar holds node_modules, which does not belong in it.', 'app.asar holds src, which does not belong in it.'])
  expect((await app({ packed: { 'dist/main.js.map': '', 'dist/a.test.js': '', 'dist/node_modules/x/index.js': '' } })).problems).toEqual(['dist/a.test.js', 'dist/main.js.map', 'dist/node_modules/x/index.js'].map((file) => `app.asar holds ${file}, which people do not need.`))
})
test('the app holds exactly what was built, wherever that was', async () => {
  for (const rebuild of [true, false]) expect((await app({ built: { 'main.js.map': '{}' }, rebuild })).problems).toEqual([])
  expect((await app({ built: { 'main.js': 'other()', 'more.js': '', 'ui/index.html': undefined }, rebuild: false })).problems).toEqual(['dist/main.js in the app is not the one that was built.', 'dist/more.js was built, and is not in the app.', 'dist/ui/index.html is in the app, and was not built.'])
  expect((await app({ built: {}, rebuild: false, packed: { 'package.json': '{"main":"dist/engine-process.js"}' } })).problems).toEqual(['The app starts with dist/engine-process.js, and should with dist/main.js.'])
  expect((await app({ built: {}, rebuild: false, beside: { [inAddon('app/start.js')]: 'changed' } })).problems).toContain('dist/addon/app/start.js in the app is not the one that was built.')
})
test('the app starts', async () => { expect((await app({ packed: { 'package.json': '{"main":"dist/other.js"}' } })).problems).toEqual(['app.asar does not hold dist/other.js, with which the app starts.']) })
test('nothing tells where the app was built', async () => {
  const said = async (text: string) => (await app({ packed: { 'dist/main.js': text } })).problems
  for (const path of [homedir(), userInfo().homedir, join(homedir(), 'x'), JSON.stringify(join(homedir(), 'x')), encodeURI(homedir().replaceAll('\\', '/'))]) expect(await said(`a ${path} b`)).toEqual(['app.asar says where it was built: dist/main.js.'])
  expect(await said('/home/somebody')).toEqual([])
  expect((await app({ beside: { 'Contents/Info.plist': `<string>${homedir()}</string>` } })).problems).toEqual(['Contents/Info.plist says where the app was built.'])
})
test('each fuse counts', async () => {
  for (const [at, name] of [[0, 'RunAsNode'], [2, 'EnableNodeOptionsEnvironmentVariable'], [3, 'EnableNodeCliInspectArguments'], [4, 'EnableEmbeddedAsarIntegrityValidation'], [5, 'OnlyLoadAppFromAsar'], [7, 'GrantFileProtocolExtraPrivileges']] as const) {
    const isOn = CLOSED[at] === '1', fuses = [...CLOSED].map((f, i) => (i === at ? (isOn ? '0' : '1') : f)).join('')
    expect((await app({ fuses })).problems).toEqual([`The fuse ${name} is ${isOn ? 'off' : 'on'}, and should be ${isOn ? 'on' : 'off'}.`])
  }
})
test('Claude Code can read the add-on: it lies beside the packed app, whole and unchanged', async () => {
  expect((await app({ unpack: '**/dist/addon/{open.mjs,app/**,hooks/**,.claude-plugin/**}' })).problems).toEqual(['Other programs cannot read dist/addon/skills/open/SKILL.md: it is inside app.asar, missing or changed.'])
  expect((await app({ beside: { 'Contents/Resources/app.asar.unpacked/dist/addon/hooks/hooks.json': '{}' } })).problems).toEqual(['Other programs cannot read dist/addon/hooks/hooks.json: it is inside app.asar, missing or changed.'])
  expect((await app({ unpack: '**/dist/{addon/{**,.claude-plugin/**},ui/**}' })).problems).toEqual(['dist/ui/index.html lies outside of app.asar, where it can be changed.'])
})
const inAddon = (file: string) => `Contents/Resources/app.asar.unpacked/dist/addon/${file}`
test.each(PARTS)('the add-on is not whole without %s, or with another one in its place', async (file) => {
  for (const text of [undefined, 'changed']) expect((await app({ beside: { [inAddon(file)]: text } })).problems).toEqual([`Other programs cannot read dist/addon/${file}: it is inside app.asar, missing or changed.`])
})
test('nothing else is in the add-on, and nothing in it says where it was built', async () => {
  expect((await app({ beside: { [inAddon('app/old.js')]: 'x()' } })).problems).toEqual(['dist/addon/app/old.js does not belong in the add-on.'])
  for (const home of [homedir(), userInfo().homedir]) expect((await app({ beside: { [inAddon('app/start.js')]: `// ${home}` } })).problems).toContain('Contents/Resources/app.asar.unpacked/dist/addon/app/start.js says where the app was built.')
})
test('the licences of the project and of Electron are in it', async () => {
  expect((await app({ beside: { 'Contents/Resources/LICENSE': undefined, 'Contents/Resources/THIRD-PARTY.md': 'Old.', 'Contents/Resources/LICENSES.chromium.html': undefined } })).problems)
    .toEqual(['LICENSE is not in the app as the project has it.', 'THIRD-PARTY.md is not in the app as the project has it.', 'LICENSES.chromium.html is missing.'])
  // Until the project has them.
  expect((await app({ project: { LICENSE: undefined, 'THIRD-PARTY.md': undefined }, beside: { 'Contents/Resources/LICENSE': undefined, 'Contents/Resources/THIRD-PARTY.md': undefined } })).problems).toEqual([])
})
test('nothing is left of what Electron and electron-builder bring for others', async () => {
  expect((await app({ beside: { 'Contents/Resources/default_app.asar': '', 'Contents/Resources/app-update.yml': '', 'Contents/Resources/it.lproj/x': '' } })).problems).toEqual(['app-update.yml does not belong in the app.', 'default_app.asar does not belong in the app.', 'There are texts in other languages than English: it.lproj.'])
  expect((await app({ platform: 'linux', beside: { 'locales/de.pak': '' } })).problems).toEqual(['There are texts in other languages than English: de.pak.'])
})
test('English has several forms, and all of them stay', async () => {
  expect((await app({ platform: 'win', beside: Object.fromEntries(['en-US_FEMININE', 'en-US_MASCULINE', 'en-US_NEUTER', 'en-GB'].map((name) => [`locales/${name}.pak`, ''])) })).problems).toEqual([])
  expect((await app({ beside: Object.fromEntries(['en_FEMININE', 'en_GB_NEUTER', 'en_GB'].map((name) => [`Contents/Resources/${name}.lproj/x`, ''])) })).problems).toEqual([])
  expect((await app({ platform: 'win', beside: { 'locales/de_FEMININE.pak': '', 'locales/enx.pak': '' } })).problems).toEqual(['There are texts in other languages than English: de_FEMININE.pak, enx.pak.'])
})
test('the app asks macOS for no camera or microphone, and for no way around its rules for the network', async () => {
  const beside = { 'Contents/Info.plist': '<key>NSCameraUsageDescription</key><string>x</string><key>NSAllowsArbitraryLoads</key><true/>' }
  expect((await app({ beside })).problems).toEqual(['Contents/Info.plist holds NSCameraUsageDescription, which the app does not need.', 'Contents/Info.plist holds NSAllowsArbitraryLoads, which the app does not need.'])
})

// What codesign says, with made-up names.
const JIT = 'com.apple.security.cs.allow-jit', holds = (...keys: string[]) => keys.map((key) => `<key>${key}</key><true/>`).join('')
const NOBODY = { details: 'CodeDirectory v=20400 size=1 flags=0x2(adhoc) hashes=3+7\nSignature=adhoc\nTeamIdentifier=not set', entitlements: holds(JIT) }
const DEVELOPER = { details: 'CodeDirectory v=20500 size=1 flags=0x10000(runtime) hashes=3+7\nAuthority=Developer ID Application: Made Up (MADEUP1234)\nAuthority=Developer ID Certification Authority\nTeamIdentifier=MADEUP1234', entitlements: holds(JIT) }
const signed = (part: { details: string; entitlements?: string }, more = {}) => readSignature({ parts: [{ name: 'Subherd.app', ...part }], isWhole: true, isChecked: false, ...more })
const OPEN = { identity: '-', hardenedRuntime: false, notarize: false }, CLOSED_APP = { hardenedRuntime: true, notarize: true }

test('a signature is what was decided', () => {
  expect(signatureProblems(signed(NOBODY), OPEN)).toEqual([]); expect(signatureProblems(signed(DEVELOPER, { isChecked: true }), CLOSED_APP)).toEqual([])
  expect(signatureProblems(signed(NOBODY), CLOSED_APP)).toEqual(['Subherd.app is signed without a name, and should be signed by a developer.', 'Subherd.app runs without the hardened runtime.', 'Apple has not checked the app.'])
  expect(signatureProblems(signed(DEVELOPER), CLOSED_APP)).toEqual(['Apple has not checked the app.']); expect(signatureProblems(signed(DEVELOPER), { ...CLOSED_APP, notarize: false })).toEqual([])
  expect(signatureProblems(signed(DEVELOPER), OPEN)).toEqual(['Subherd.app is signed by a developer, and should be signed without a name.'])
  expect(signatureProblems(signed(NOBODY, { isWhole: false }), OPEN)).toEqual(['The signature does not fit the app: something is missing or was changed.'])
  expect(signatureProblems(signed({ details: 'code object is not signed at all' }), OPEN)).toEqual(['Subherd.app is not signed, and should be signed without a name.'])
  expect(signatureProblems(signed({ ...DEVELOPER, details: DEVELOPER.details.replace('Developer ID Application', 'Apple Development') }, { isChecked: true }), CLOSED_APP)).toEqual(['Subherd.app is signed by somebody else, and should be signed by a developer.'])
})
test('the app may do what the project says and no more, and so may its helpers', () => {
  expect(signatureProblems(signed({ ...NOBODY, entitlements: holds(JIT, 'com.apple.security.device.camera') }), OPEN)).toEqual(['Subherd.app may do com.apple.security.device.camera, which it does not need.'])
  const parts = [{ name: 'Subherd.app', ...NOBODY }, { name: 'Subherd Helper.app', ...NOBODY, entitlements: '' }, { name: 'Electron Framework.framework', details: NOBODY.details }]
  expect(signatureProblems(readSignature({ parts, isWhole: true, isChecked: false }), OPEN)).toEqual([`Subherd Helper.app may not do ${JIT}, which it needs.`])
})
test('one line says how it is signed, and names nobody', () => {
  expect(signatureLine(signed(NOBODY))).toBe('Signed without a name. Not checked by Apple.'); expect(signatureLine(signed(DEVELOPER))).toBe('Signed by a developer. Not checked by Apple.'); expect(signatureLine(signed(DEVELOPER, { isChecked: true }))).toBe('Signed by a developer. Checked by Apple.')
  expect(JSON.stringify([signed(DEVELOPER), signatureProblems(signed(DEVELOPER), OPEN)])).not.toMatch(/Made Up|MADEUP/)
})
test('a word that it does not know is a mistake, and --release off the Mac too', () => {
  expect(readWords(['a b.app'], 'mac')).toEqual({ app: 'a b.app', isRelease: false, hasDist: false }); expect(readWords(['x.app', '--dist', '--release'], 'mac')).toEqual({ app: 'x.app', isRelease: true, hasDist: true }); expect(readWords(['--release', 'x.app'], 'mac')).toEqual({ app: 'x.app', isRelease: true, hasDist: false })
  for (const words of [[], ['--release'], ['--dist'], ['x.app', '--relase'], ['x.app', 'y.app'], ['x.app', '-release']]) expect(() => readWords(words, 'mac'), words.join()).toThrow('Usage: node scripts/check-package.mjs <app> [--release]')
  expect(() => readWords(['x', '--release'], 'win')).toThrow('--release is for the Mac: nothing is signed for win.'); expect(readWords(['x'], 'linux')).toEqual({ app: 'x', isRelease: false, hasDist: false })
})
test('an app that is not there is said to be missing', async () => { expect(await listProblems(join(tmpdir(), 'nowhere.app'), { platform: 'mac', root: tmpdir() })).toEqual([`There is no app at ${join(tmpdir(), 'nowhere.app')}.`]) })
