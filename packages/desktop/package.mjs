// Makes the installer that people download, from what `npm run build` made: node packages/desktop/package.mjs
//   [--mac|--win|--linux]  for this system, because installers for another one are not built here
//   [--arm64|--x64]        for one kind of processor instead of all that this system's installers are for
//   [--dir]                the app alone, without the installer around it
//   [--release]            fails unless the Mac app is signed by a developer and checked by Apple
//   [--download]           allows fetching Electron for a processor other than this computer's, unless scripts/release/electron.mjs did
// electron-builder fetches its own tools from its releases on GitHub. ELECTRON_BUILDER_CACHE says where they stay.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, resolve } from 'node:path'
import { listProblems, signatureLine, signatureOf, signatureProblems } from '../../scripts/check-package.mjs'
import { CERTIFICATE, isFile, KEY_FOR_APPLE, runMain, secretsOf, SHORTEST, withoutDebug } from './secrets.mjs'

export { secretsOf }

const here = import.meta.dirname, root = join(here, '../..'), require = createRequire(import.meta.url)
const SYSTEMS = { darwin: 'mac', win32: 'win', linux: 'linux' }
const ARCHS = { mac: ['arm64', 'x64'], win: ['x64'], linux: ['x64'] }
const USAGE = 'Usage: npm run package:desktop -- [--mac|--win|--linux] [--arm64|--x64] [--dir] [--release] [--download]'

/** `electrons` names the kinds of processor for which Electron is there. */
export function readArguments(line, { system, arch, electrons = [arch], env = {} }) {
  const platforms = Object.values(SYSTEMS).filter((p) => line.includes(`--${p}`)), named = ['arm64', 'x64'].filter((a) => line.includes(`--${a}`))
  const words = [...Object.values(SYSTEMS), 'arm64', 'x64', 'dir', 'release', 'download'], known = words.map((name) => `--${name}`)
  // Without the two hyphens npm takes such a word as a setting of its own, and says so only in this variable.
  const kept = words.find((word) => env[`npm_config_${word}`] === 'true')
  if (kept) throw new Error(`npm kept --${kept} for itself. Two hyphens before it pass it on: npm run package:desktop -- --${kept}`)
  if (line.some((word) => !known.includes(word)) || platforms.length > 1) throw new Error(USAGE)
  const here = SYSTEMS[system], platform = platforms[0] ?? here
  if (platform !== here) throw new Error(`Installers for ${platform} are only built on ${platform}.`)
  const archs = named.length ? named : ARCHS[platform], none = archs.find((a) => !ARCHS[platform].includes(a)), missing = archs.find((a) => !electrons.includes(a))
  if (none) throw new Error(`There is no installer for ${platform} on ${none}.`)
  if (missing && !line.includes('--download')) throw new Error(`The app for ${missing} needs an Electron that this computer does not have. Add --download to fetch it, or --${arch} to leave it out.`)
  const isRelease = line.includes('--release')
  if (isRelease && platform !== 'mac') throw new Error(`--release is for the Mac: nothing is signed for ${platform}.`)
  return { platform, archs, installer: !line.includes('--dir'), isRelease }
}

/** electron-builder signs nothing when one of these is set. */
const PULL_REQUEST = ['GITHUB_BASE_REF', 'TRAVIS_PULL_REQUEST', 'CIRCLE_PULL_REQUEST', 'BITRISE_PULL_REQUEST', 'APPVEYOR_PULL_REQUEST_NUMBER']
const entitlements = join(here, 'entitlements.plist')

/** Whether electron-builder can read it, by its own rules. It would repeat anything else in its error. */
function isCertificate(link) {
  const { decodeCscLinkBase64, resolveCscLinkPath } = require('builder-util')
  return decodeCscLinkBase64(link) !== null || isFile(resolveCscLinkPath(link, here))
}

/**
 * How the Mac app is signed. CSC_LINK is the certificate with CSC_KEY_PASSWORD, and APPLE_API_KEY with its ID and issuer lets Apple check the app.
 * electron-builder reads their values itself, so none of them gets into the settings. An empty one, as GitHub gives for a missing secret, is none.
 * Half of something is a mistake: nobody should believe that an app is signed when it isn't.
 */
export function signing(env, { isRelease = false } = {}) {
  const lacks = (names) => names.filter((name) => (env[name] ?? '').trim() === ''), demand = (names, why) => { const missing = lacks(names); if (missing.length) throw new Error(`${why}: ${missing.join(', ')} missing.`) }
  const hasSome = (names) => lacks(names).length < names.length
  if (isRelease) demand([...CERTIFICATE, ...KEY_FOR_APPLE], 'A release has to be signed and checked by Apple')
  if (!hasSome(CERTIFICATE) && hasSome(KEY_FOR_APPLE)) demand(CERTIFICATE, 'Apple only checks a signed app')
  if (hasSome(CERTIFICATE)) demand(CERTIFICATE, 'The certificate is not complete')
  if (hasSome(KEY_FOR_APPLE)) demand(KEY_FOR_APPLE, 'The key for Apple is not complete')
  const may = { entitlements, entitlementsInherit: entitlements }
  // Macs with Apple chips start nothing that has no signature at all. This one names nobody. The hardened runtime would refuse Electron's own libraries with it.
  if (!hasSome(CERTIFICATE)) return { identity: '-', hardenedRuntime: false, timestamp: 'none', notarize: false, ...may }
  if (PULL_REQUEST.some((name) => !['', 'false'].includes(env[name] ?? ''))) throw new Error('electron-builder does not sign in a pull request. Build there without a certificate.')
  // No message repeats a value: the log may be public.
  if (!isCertificate(env.CSC_LINK.trim())) throw new Error('CSC_LINK is neither a certificate in base64 nor a file that exists.')
  // electron-builder hides a password only up to the first white space, or up to the second quotation mark.
  if (env.CSC_KEY_PASSWORD.length < SHORTEST || /\s|^["']/.test(env.CSC_KEY_PASSWORD)) throw new Error(`CSC_KEY_PASSWORD would show up in the log. It needs at least ${SHORTEST} characters, no white space, and no quotation mark at the start. Export the certificate again with another password.`)
  if (hasSome(KEY_FOR_APPLE) && !isFile(resolve(env.APPLE_API_KEY))) throw new Error('APPLE_API_KEY has to be the path of a file that exists, not the key itself.')
  return { forceCodeSigning: true, hardenedRuntime: true, notarize: hasSome(KEY_FOR_APPLE), ...may }
}

/**
 * Takes out of the environment what electron-builder must not see. It takes even an empty CSC_LINK for a certificate, and makes a keychain for it;
 * CSC_KEYCHAIN names another one to look in, and an Apple ID would go before the key for Apple.
 */
export function leaveOnly(env, isSigned) {
  const stays = isSigned ? [...CERTIFICATE, ...KEY_FOR_APPLE] : []
  for (const name of Object.keys(env)) if ((/^((WIN_)?CSC|APPLE)_/i.test(name) || PULL_REQUEST.includes(name)) && !stays.includes(name)) delete env[name]
  if (!isSigned) env.CSC_IDENTITY_AUTO_DISCOVERY = 'false'
}

const LICENCES = ['LICENSE', 'THIRD-PARTY.md']
const staticSettings = () => JSON.parse(readFileSync(join(here, 'electron-builder.json'), 'utf8'))

/** What electron-builder.json can't say. electron-builder reads that file by itself and puts this over it. */
export function settingsFor({ platform, env, root, isRelease }) {
  // The account that publishes the app is named in `appId` alone.
  const { appId } = staticSettings(), [, , account, name] = appId.split('.')
  return {
    extraMetadata: { homepage: `https://github.com/${account}/${name}` },
    linux: { maintainer: `Subherd <${account}@users.noreply.github.com>` },
    extraResources: LICENCES.filter((name) => existsSync(join(root, name))).map((name) => ({ from: join(root, name), to: name })),
    ...(platform === 'mac' ? { mac: signing(env, { isRelease }) } : {}),
  }
}

/**
 * For an app without a certificate. Even with `identity: "-"`, electron-builder asks the keychain of whoever builds for all certificates,
 * and would take one with a hyphen in its name. It doesn't ask when it believes that it has the answer already.
 */
export function leaveKeychainAlone(signer) {
  if (!('findIdentityRawResult' in signer)) throw new Error('This electron-builder looks for certificates in another way. Find out how to keep it from the keychain first.')
  signer.findIdentityRawResult = Promise.resolve([])
}

/** Where Electron for this kind of processor lies unpacked, or undefined. Another one than this computer's is only there after scripts/release/electron.mjs. */
export function electronOf(arch, folder = join(root, 'node_modules/electron')) {
  const version = (name) => { const file = join(folder, name, 'version'); return existsSync(file) ? readFileSync(file, 'utf8').trim() : undefined }, name = arch === process.arch ? 'dist' : `dist-${arch}`
  return version(name) && version(name) === version('dist') ? join(folder, name) : undefined
}

const megabytes = (path) => `${(statSync(path).size / 1e6).toFixed(1)} MB`

/** Packs what is built. Gives back each app with the installers around it. */
export async function pack({ platform, archs, installer, settings }) {
  const electron = join(root, 'node_modules/electron/dist'), { Arch, build, Platform } = await import('electron-builder')
  const system = { mac: Platform.MAC, win: Platform.WINDOWS, linux: Platform.LINUX }[platform], packed = []
  rmSync(join(here, 'release'), { recursive: true, force: true })
  for (const arch of archs) {
    const unpacked = electronOf(arch), folder = join(here, 'release', `${platform}${arch === 'x64' ? '' : `-${arch}`}${platform === 'mac' ? '' : '-unpacked'}`)
    const files = await build({
      projectDir: here, publish: 'never', targets: system.createTarget(installer ? [] : ['dir'], Arch[arch]),
      config: {
        ...settings, electronVersion: readFileSync(join(electron, 'version'), 'utf8').trim(),
        ...(unpacked ? { electronDist: unpacked, afterExtract: ({ appOutDir }) => leaveOutDemo(appOutDir, platform) } : {}),
        ...(platform === 'mac' ? { afterPack: ({ appOutDir }) => askForLess(join(appOutDir, 'Subherd.app/Contents/Info.plist')), mac: { ...settings.mac, extraResources: licencesOfElectron(electron) } } : {}),
      },
    })
    packed.push({ app: platform === 'mac' ? join(folder, 'Subherd.app') : folder, files: files.filter((f) => statSync(f).isFile()) })
  }
  return packed
}

/** The whole build. Gives back what the program ends with. Only `runMain` starts it, because what it says can hold secrets. */
export async function main(line) {
  const { platform, archs, installer, isRelease } = readArguments(line, { system: process.platform, arch: process.arch, electrons: ['arm64', 'x64'].filter((arch) => arch === process.arch || electronOf(arch)), env: process.env })
  const settings = settingsFor({ platform, env: process.env, root, isRelease }), isSigned = settings.mac?.forceCodeSigning === true
  if (!existsSync(join(root, 'node_modules/electron/dist/version'))) throw new Error('Electron is not unpacked yet. Run: node node_modules/electron/install.js')
  if (!existsSync(join(here, 'dist/main.js'))) throw new Error('There is nothing to pack yet. Run: npm run build')
  const missing = LICENCES.filter((name) => !existsSync(join(root, name)))
  if (missing.length) console.log(`Not in the app, because the project does not have it yet: ${missing.join(', ')}.`)
  leaveOnly(process.env, isSigned)
  if (platform === 'mac' && !isSigned) leaveKeychainAlone(require('app-builder-lib/out/codeSign/macCodeSign'))

  let isBad = false
  for (const { app, files } of await pack({ platform, archs, installer, settings })) {
    const found = platform === 'mac' ? await signatureOf(app) : undefined
    const problems = [...await listProblems(app, { platform, root, dist: join(here, 'dist'), rebuild: false }), ...(found ? signatureProblems(found, settings.mac) : [])]; isBad ||= problems.length > 0
    console.log([`${relative(root, app)}: ${problems.length ? 'NOT AS IT SHOULD BE' : 'as it should be'}`, ...problems.map((p) => `  ${p}`), ...(found ? [signatureLine(found)] : []), ...files.map((f) => `${relative(root, f)}: ${megabytes(f)}`)].join('\n'))
  }
  return isBad ? 1 : 0
}

/** Electron's app says that it may want the camera, the microphone and Bluetooth, and unprotected connections. This one wants none of them. */
function askForLess(info) {
  const keys = Object.keys(JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', info], { encoding: 'utf8' })))
  for (const key of keys) if (key === 'NSAppTransportSecurity' || /^NS\w+UsageDescription$/.test(key)) execFileSync('/usr/bin/plutil', ['-remove', key, info])
}

/** Electron's folder has a small app of its own, for starting it without one. */
function leaveOutDemo(appOutDir, platform) {
  rmSync(join(appOutDir, platform === 'mac' ? 'Electron.app/Contents/Resources' : 'resources', 'default_app.asar'), { force: true })
  if (platform !== 'mac') rmSync(join(appOutDir, 'version'), { force: true })
}

/** On a Mac they lie beside Electron, outside of what gets packed. */
const licencesOfElectron = (electron) => [{ from: join(electron, 'LICENSE'), to: 'LICENSE.electron.txt' }, { from: join(electron, 'LICENSES.chromium.html'), to: 'LICENSES.chromium.html' }]

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const values = secretsOf(process.env)
  // Node reads this one before anything here can take it away.
  if (values.some((value) => value?.trim()) && process.env.NODE_DEBUG) { console.error('NODE_DEBUG makes Node show the certificate and its password. Unset it first.'); process.exitCode = 1 }
  else process.exitCode = await runMain(import.meta.url, process.argv.slice(2), { env: withoutDebug(process.env, values), values })
}
