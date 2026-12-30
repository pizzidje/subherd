import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { expect, test } from 'vitest'
import { APP_ID, APP_NAME } from '../../engine/src/brand.js'
import { electronOf, leaveKeychainAlone, leaveOnly, readArguments, secretsOf, settingsFor, signing } from '../package.mjs'

// The settings alone. What they make of the app is checked in the packed app itself, by scripts/check-package.mjs.
const desktop = join(import.meta.dirname, '..'), require = createRequire(import.meta.url)
const settings = JSON.parse(readFileSync(join(desktop, 'electron-builder.json'), 'utf8'))
/** Made up. */
const CERTIFICATE = { CSC_LINK: 'bWFkZSB1cA==', CSC_KEY_PASSWORD: 'made-up-password' }, KEY = { APPLE_API_KEY: join(desktop, 'package.json'), APPLE_API_KEY_ID: 'made-up-id', APPLE_API_ISSUER: 'made-up-issuer' }
const entitlements = join(desktop, 'entitlements.plist')

test('without a certificate the Mac app gets a signature without a name, and nothing goes to Apple', () => {
  for (const env of [{}, { CSC_LINK: '', CSC_KEY_PASSWORD: '', APPLE_API_KEY: ' ' }, { GITHUB_BASE_REF: 'main' }]) expect(signing(env)).toEqual({ identity: '-', hardenedRuntime: false, timestamp: 'none', notarize: false, entitlements, entitlementsInherit: entitlements })
})
test('with a certificate and a key for Apple it is signed and checked by Apple, or there is no app', () => {
  expect(signing({ ...CERTIFICATE, ...KEY })).toEqual({ forceCodeSigning: true, hardenedRuntime: true, notarize: true, entitlements, entitlementsInherit: entitlements })
})
test('the file with what the app may do is found from any folder', () => {
  for (const env of [{}, CERTIFICATE]) for (const path of [signing(env).entitlements, signing(env).entitlementsInherit]) { expect(isAbsolute(path)).toBe(true); expect(existsSync(path)).toBe(true) }
})
test('with a certificate alone it is signed, and Apple is not asked', () => { expect(signing(CERTIFICATE)).toMatchObject({ forceCodeSigning: true, hardenedRuntime: true, notarize: false }) })
test('half of what signing or Apple needs is a mistake, and no reason to do less', () => {
  expect(() => signing(KEY)).toThrow('Apple only checks a signed app: CSC_LINK, CSC_KEY_PASSWORD missing.')
  expect(() => signing({ ...CERTIFICATE, CSC_KEY_PASSWORD: '' })).toThrow('The certificate is not complete: CSC_KEY_PASSWORD missing.')
  expect(() => signing({ CSC_LINK: '', CSC_KEY_PASSWORD: 'made-up-password' })).toThrow('The certificate is not complete: CSC_LINK missing.')
  expect(() => signing({ ...CERTIFICATE, APPLE_API_KEY: 'made-up.p8', APPLE_API_ISSUER: ' ' })).toThrow('The key for Apple is not complete: APPLE_API_KEY_ID, APPLE_API_ISSUER missing.')
  expect(() => signing({ ...CERTIFICATE, APPLE_API_KEY_ID: 'made-up-id' })).toThrow('The key for Apple is not complete: APPLE_API_KEY, APPLE_API_ISSUER missing.')
})
/** What an error says when there is one. */
const complaint = (env: Record<string, string>) => { try { signing(env) } catch (error) { return (error as Error).message } return '' }
test('a certificate or a key that is not where it should be is a mistake, and nobody repeats it', () => {
  for (const CSC_LINK of ['made-up-certificate', 'bWFkZ//SB1cA', '/nowhere/made-up.p12', desktop, 'https://example.com/made-up.p12', join(desktop, 'package.json', 'made-up.p12')]) expect(complaint({ ...CERTIFICATE, CSC_LINK })).toBe('CSC_LINK is neither a certificate in base64 nor a file that exists.')
  for (const CSC_LINK of [join(desktop, 'package.json'), 'package.json', `data:application/x-pkcs12;base64,bWFkZQ`, 'x'.repeat(2049)]) expect(complaint({ ...CERTIFICATE, CSC_LINK })).toBe('')
  for (const APPLE_API_KEY of [`${'-'.repeat(5)}BEGIN PRIVATE KEY${'-'.repeat(5)}\nmade-up`, 'made-up.p8', desktop, `${KEY.APPLE_API_KEY}\n`, join(KEY.APPLE_API_KEY, 'made-up.p8'), 'made/up'.repeat(2_000)]) expect(complaint({ ...CERTIFICATE, ...KEY, APPLE_API_KEY })).toBe('APPLE_API_KEY has to be the path of a file that exists, not the key itself.')
})
test('a password that electron-builder would show in part is refused, and nobody repeats it', () => {
  for (const CSC_KEY_PASSWORD of ['made up secret words', 'made-up-password\n', 'made\tup-password', '"made"up-password', "'made-up-password", 'short-1']) expect(complaint({ ...CERTIFICATE, CSC_KEY_PASSWORD })).toBe('CSC_KEY_PASSWORD would show up in the log. It needs at least 8 characters, no white space, and no quotation mark at the start. Export the certificate again with another password.')
  for (const CSC_KEY_PASSWORD of ['made-up"password', '$made`up\\é!']) expect(complaint({ ...CERTIFICATE, CSC_KEY_PASSWORD })).toBe('')
})
test('what the build hides are the five values, and what is in the file of the key', () => {
  const dir = mkdtempSync(join(tmpdir(), 'key-')), file = join(dir, 'made-up.p8'); writeFileSync(file, 'made-up line 1\nmade-up line 2\n')
  try { expect(secretsOf({ ...CERTIFICATE, ...KEY, APPLE_API_KEY: file, PATH: '/bin' }).filter(Boolean).sort()).toEqual([...Object.values(CERTIFICATE), file, KEY.APPLE_API_KEY_ID, KEY.APPLE_API_ISSUER, 'made-up line 1\nmade-up line 2\n'].sort()) } finally { rmSync(dir, { recursive: true, force: true }) }
  for (const APPLE_API_KEY of ['made-up.p8', desktop, join(desktop, 'package.json', 'x'), 'made/up'.repeat(2_000)]) expect(secretsOf({ APPLE_API_KEY }).filter(Boolean)).toEqual([APPLE_API_KEY])
  expect(secretsOf({}).filter(Boolean)).toEqual([])
})
test('npm keeps words for itself when the two hyphens are missing, and that is not overlooked', () => {
  const words = (env: Record<string, string>, ...line: string[]) => () => readArguments(line, { system: 'darwin', arch: 'arm64', env })
  for (const word of ['release', 'arm64', 'dir', 'download', 'mac']) expect(words({ [`npm_config_${word}`]: 'true' }, '--mac', '--arm64')).toThrow(`npm kept --${word} for itself.`)
  expect(words({ npm_config_loglevel: 'silent', npm_config_release: '' }, '--mac', '--arm64')).not.toThrow()
})
test('a release is signed and checked by Apple, or it is not even built', () => {
  expect(signing({ ...CERTIFICATE, ...KEY }, { isRelease: true })).toMatchObject({ forceCodeSigning: true, notarize: true })
  expect(() => signing({}, { isRelease: true })).toThrow('A release has to be signed and checked by Apple: CSC_LINK, CSC_KEY_PASSWORD, APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_API_ISSUER missing.')
  expect(() => signing(CERTIFICATE, { isRelease: true })).toThrow('A release has to be signed and checked by Apple: APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_API_ISSUER missing.')
})
test('electron-builder signs nothing in a pull request, so a certificate there is a mistake', () => {
  for (const name of ['GITHUB_BASE_REF', 'TRAVIS_PULL_REQUEST', 'CIRCLE_PULL_REQUEST', 'BITRISE_PULL_REQUEST', 'APPVEYOR_PULL_REQUEST_NUMBER']) expect(() => signing({ ...CERTIFICATE, [name]: '7' }), name).toThrow('electron-builder does not sign in a pull request')
  expect(signing({ ...CERTIFICATE, TRAVIS_PULL_REQUEST: 'false', GITHUB_BASE_REF: '' })).toMatchObject({ forceCodeSigning: true })
})

/** Everything that electron-builder looks at when it signs. */
const OTHERS = { CSC_KEYCHAIN: 'a.keychain', CSC_NAME: 'x', CSC_INSTALLER_LINK: 'x', CSC_INSTALLER_KEY_PASSWORD: 'x', CSC_FOR_PULL_REQUEST: 'true', WIN_CSC_LINK: '', WIN_CSC_KEY_PASSWORD: 'x', APPLE_ID: 'x', APPLE_APP_SPECIFIC_PASSWORD: 'x', APPLE_TEAM_ID: 'x', APPLE_KEYCHAIN: 'x', APPLE_KEYCHAIN_PROFILE: 'x' }
test('a build without a certificate shows electron-builder nothing that leads to one, not even an empty value', () => {
  const env: Record<string, string> = { PATH: '/bin', ...OTHERS, CSC_LINK: '', CSC_KEY_PASSWORD: '', APPLE_API_KEY: '', GITHUB_BASE_REF: 'main', CSC_IDENTITY_AUTO_DISCOVERY: 'true' }
  leaveOnly(env, false); expect(env).toEqual({ PATH: '/bin', CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
})
test('a build with a certificate shows it that one and the key for Apple, and no other way in', () => {
  const env: Record<string, string> = { PATH: '/bin', ...OTHERS, ...CERTIFICATE, ...KEY, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }; leaveOnly(env, true); expect(env).toEqual({ PATH: '/bin', ...CERTIFICATE, ...KEY })
})
test('all names that the installed electron-builder reads are known here', () => {
  const lib = join(require.resolve('app-builder-lib/package.json'), '../out'), used = new Set(readdirSync(lib, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.js')).flatMap((f) => [...readFileSync(join(lib, f), 'utf8').matchAll(/process\.env\.((?:WIN_)?CSC_\w+|APPLE_\w+)/g)].map((m) => m[1]!)))
  expect(used.size).toBeGreaterThan(9); expect([...used].filter((name) => !(name in { ...OTHERS, ...CERTIFICATE, ...KEY, CSC_IDENTITY_AUTO_DISCOVERY: '' }))).toEqual([])
})
test('no value of a secret is in the settings', () => {
  const text = JSON.stringify(settingsFor({ platform: 'mac', env: { ...CERTIFICATE, ...KEY }, root: desktop })); for (const value of Object.values({ ...CERTIFICATE, ...KEY })) expect(text).not.toContain(value)
})
test('the signed app may do no more than its engine needs', () => {
  expect([...readFileSync(join(desktop, 'entitlements.plist'), 'utf8').matchAll(/<key>(.*?)<\/key>/g)].map((m) => m[1])).toEqual(['com.apple.security.cs.allow-jit'])
})

test('looking for a certificate finds none without looking', async () => {
  const signer = { findIdentityRawResult: null as Promise<string[]> | null }; leaveKeychainAlone(signer); expect(await signer.findIdentityRawResult).toEqual([])
  expect(() => leaveKeychainAlone({})).toThrow('electron-builder')
})
test('the installed electron-builder still has the place where that is said', () => { expect('findIdentityRawResult' in require('app-builder-lib/out/codeSign/macCodeSign')).toBe(true) })

test('each system gets its installer', () => {
  expect([settings.mac.target, settings.win.target, settings.linux.target]).toEqual([['dmg'], ['nsis'], ['deb']])
  const all = (...line: string[]) => readArguments(line, { system: 'darwin', arch: 'arm64' })
  expect(all('--mac', '--download')).toEqual({ platform: 'mac', archs: ['arm64', 'x64'], installer: true, isRelease: false }); expect(all('--mac', '--arm64', '--dir')).toEqual({ platform: 'mac', archs: ['arm64'], installer: false, isRelease: false })
  expect(readArguments([], { system: 'win32', arch: 'x64' })).toEqual({ platform: 'win', archs: ['x64'], installer: true, isRelease: false }); expect(readArguments(['--linux'], { system: 'linux', arch: 'x64' })).toEqual({ platform: 'linux', archs: ['x64'], installer: true, isRelease: false })
  expect(all('--mac', '--arm64', '--release')).toMatchObject({ isRelease: true }); expect(() => readArguments(['--win', '--release'], { system: 'win32', arch: 'x64' })).toThrow('--release is for the Mac: nothing is signed for win.')
})
test('nothing is fetched and nothing is built for another system unless somebody says so', () => {
  const all = (...line: string[]) => () => readArguments(line, { system: 'darwin', arch: 'arm64' })
  expect(all('--mac')).toThrow('The app for x64 needs an Electron that this computer does not have. Add --download to fetch it, or --arm64 to leave it out.')
  expect(readArguments(['--mac'], { system: 'darwin', arch: 'arm64', electrons: ['arm64', 'x64'] }).archs).toEqual(['arm64', 'x64'])
  expect(all('--win')).toThrow('Installers for win are only built on win.'); expect(all('--linux')).toThrow('Installers for linux are only built on linux.')
  for (const line of [['--mac', '--win'], ['--arm64', '--x64', '--quick'], ['mac']]) expect(all(...line)).toThrow('Usage')
  expect(() => readArguments(['--win', '--arm64', '--download'], { system: 'win32', arch: 'x64' })).toThrow('There is no installer for win on arm64.')
})

test('the name, the number of the system and the addresses come from one place', () => {
  expect([settings.productName, settings.extraMetadata.name, settings.linux.executableName, settings.deb.packageName]).toEqual([APP_NAME, APP_ID, `${APP_ID}-desktop`, APP_ID])
  const { appId } = settings, account = appId.split('.')[2]; expect(appId).toBe('io.github.pizzidje.subherd')
  const made = settingsFor({ platform: 'linux', env: {}, root: desktop }); expect(made.extraMetadata.homepage).toBe(`https://github.com/${account}/${APP_ID}`); expect(made.linux.maintainer).toBe(`${APP_NAME} <${account}@users.noreply.github.com>`)
  expect(readFileSync(join(desktop, 'electron-builder.json'), 'utf8').split(account)).toHaveLength(2)
})
test('nothing is published, no update is looked for, and the app is closed to other programs', () => {
  expect(settings.publish).toBe(null); expect([settings.dmg.writeUpdateInfo, settings.nsis.differentialPackage]).toEqual([false, false])
  expect(settings.electronFuses).toEqual({ runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true, grantFileProtocolExtraPrivileges: false })
})
test('only what is built goes in, and the add-on lies where Claude Code can read it', () => {
  expect(settings.files).toEqual(['dist/**', 'package.json', '!**/*.map', '!**/node_modules/**']); expect(settings.asarUnpack).toEqual(['dist/addon/**']); expect(settings.electronLanguages).toEqual(['en-US'])
  // The app is built into one file, so nothing of this has to be looked for.
  expect(require('../package.json').dependencies).toBeUndefined()
})
test('the licences of the project go into the app, by the way that electron-builder copies them, and until it has them nothing is looked for', async () => {
  const root = mkdtempSync(join(tmpdir(), 'licences-')), into = join(root, 'app'), names = ['LICENSE', 'THIRD-PARTY.md'], extra = () => settingsFor({ platform: 'linux', env: {}, root }).extraResources
  try {
    expect(extra()).toEqual([]); for (const name of names) writeFileSync(join(root, name), `Made up: ${name}`)
    const { getFileMatchers, copyFiles } = require('app-builder-lib/out/fileMatcher') as { getFileMatchers(...args: unknown[]): unknown; copyFiles(...args: unknown[]): Promise<void> }
    await copyFiles(getFileMatchers({ extraResources: extra() }, 'extraResources', into, { macroExpander: (path: string) => path, customBuildOptions: {}, globalOutDir: join(root, 'out'), defaultSrc: desktop }), null)
    expect(names.map((name) => readFileSync(join(into, name), 'utf8'))).toEqual(names.map((name) => `Made up: ${name}`))
  } finally { rmSync(root, { recursive: true, force: true, maxRetries: 5 }) }
})
test('every file that the settings name is there', () => { for (const file of [settings.mac.icon, settings.win.icon, settings.linux.icon, settings.nsis.include, 'entitlements.plist']) expect(existsSync(join(desktop, file)), file).toBe(true) })

test('on Windows it installs for one user, asks for no rights and leaves the data when it goes', () => {
  expect(settings.nsis).toMatchObject({ oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, packElevateHelper: false }); expect(settings.win.requestedExecutionLevel).toBe('asInvoker')
})
test('on Windows the installer takes back the copy of itself that it keeps for updates', () => {
  const script = readFileSync(join(desktop, settings.nsis.include), 'utf8')
  expect(script).toMatch(/!macro customInstall\b[^]*Delete "\$LOCALAPPDATA\\\$\{APP_INSTALLER_STORE_FILE\}"[^]*!macroend/); expect(script).toContain(`RMDir "$LOCALAPPDATA\\${APP_ID}-updater"`); expect(script).not.toMatch(/RMDir \/r/)
})
test('on Linux the sandbox stays on: nothing starts the app without it, and the package brings what Ubuntu needs', () => {
  expect(JSON.stringify(settings)).not.toMatch(/no-sandbox/); expect(settings.deb.appArmorProfile ?? settings.deb.afterInstall).toBeUndefined()
  const templates = join(require.resolve('app-builder-lib/package.json'), '../templates/linux'); expect(readFileSync(join(templates, 'apparmor-profile.tpl'), 'utf8')).toMatch(/\buserns,/); expect(readFileSync(join(templates, 'after-install.tpl'), 'utf8')).toMatch(/apparmor_parser --replace/)
})
test('Electron for the other kind of processor is only taken in the version of our own', () => {
  const folder = mkdtempSync(join(tmpdir(), 'electron-')), other = process.arch === 'x64' ? 'arm64' : 'x64', put = (name: string, version: string) => { mkdirSync(join(folder, name), { recursive: true }); writeFileSync(join(folder, name, 'version'), version) }
  try {
    expect([electronOf(process.arch, folder), electronOf(other, folder)]).toEqual([undefined, undefined])
    put('dist', '9.9.9'); expect([electronOf(process.arch, folder), electronOf(other, folder)]).toEqual([join(folder, 'dist'), undefined])
    put(`dist-${other}`, '9.9.8'); expect(electronOf(other, folder)).toBeUndefined(); put(`dist-${other}`, '9.9.9\n'); expect(electronOf(other, folder)).toBe(join(folder, `dist-${other}`))
  } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 5 }) }
})
