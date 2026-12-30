// Looks into a packed desktop app and says what should not be so, one line for each thing: node scripts/check-package.mjs <app>
// The app is the .app on a Mac, and the folder with the program elsewhere. It never starts the app, and without a ticket from Apple in the app it needs no network.
// With --dist it also has to hold exactly what lies built in packages/desktop/dist.
// With --release a Mac app also has to be signed by a developer and checked by Apple.
import { extractFile, listPackage, statFile } from '@electron/asar'
import { FuseV1Options, getCurrentFuseWire } from '@electron/fuses'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { basename, join, relative, sep } from 'node:path'

const ON = '1'.charCodeAt(0)
/** What other programs could use to run their own code in the app, and what keeps its files as they are. */
const FUSES = { RunAsNode: false, EnableNodeOptionsEnvironmentVariable: false, EnableNodeCliInspectArguments: false, EnableEmbeddedAsarIntegrityValidation: true, OnlyLoadAppFromAsar: true, GrantFileProtocolExtraPrivileges: false }
const NOT_FOR_PEOPLE = /\.map$|\.tsx?$|\.test\.|(^|\/)(node_modules|test)\//
/** Electron brings one file for each way to speak to people. */
const ENGLISH = /^en([-_][A-Z]{2})?(_(FEMININE|MASCULINE|NEUTER))?\./, NO_TEXTS = /^(resources|chrome_\w+)\.pak$/
const ADDON = 'dist/addon/'
/** The program in the folder. Its name on Linux is a setting of electron-builder. */
const programOn = (platform) => (platform === 'win' ? 'Subherd.exe' : JSON.parse(readFileSync(join(import.meta.dirname, '../packages/desktop/electron-builder.json'), 'utf8')).linux.executableName)

const slashes = (path) => path.split(sep).join('/')
/** Every file in a folder, as paths from there. */
const filesIn = (folder) => (existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => slashes(relative(folder, join(e.parentPath, e.name)))).sort() : [])
const same = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b))

let whole
/** Every file of the add-on with what has to be in it. A part of it is built, and only building it again shows whether the packed one is whole. */
const wholeAddon = () => (whole ??= (async () => {
  const folder = mkdtempSync(join(tmpdir(), 'addon-'))
  // Only here, because the job with the certificate has nothing that builds.
  const { buildParts } = await import('../packages/addon/copy.mjs')
  try { await buildParts(folder); return new Map(filesIn(folder).map((file) => [file, readFileSync(join(folder, file))])) } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 5 }) }
})())

/** The home folder also when HOME names another one. */
const homes = () => { try { return [homedir(), userInfo().homedir] } catch { return [homedir()] } }

/** Where the app is not what was built: `packed` gives a file of the app, by its path from `dist/` on. */
function foreignIn({ files, main, packed }, { root, dist }) {
  const built = filesIn(dist).filter((file) => !NOT_FOR_PEOPLE.test(file)).map((file) => `dist/${file}`), wanted = JSON.parse(readFileSync(join(root, 'packages/desktop/package.json'), 'utf8')).main
  return [
    ...(main === wanted ? [] : [`The app starts with ${main}, and should with ${wanted}.`]),
    ...[...new Set([...built, ...files.filter((file) => file.startsWith('dist/'))])].sort().flatMap((file) => {
      if (!files.includes(file)) return [`${file} was built, and is not in the app.`]
      if (!built.includes(file)) return [`${file} is in the app, and was not built.`]
      return packed(file)?.equals(readFileSync(join(dist, file.slice('dist/'.length)))) ? [] : [`${file} in the app is not the one that was built.`]
    }),
  ]
}

/**
 * `dist` is a folder with what was built, to compare the app with it. Without `rebuild` the add-on is compared with the one in there, and
 * otherwise with one that is built anew.
 */
export async function listProblems(app, { platform, root, dist, rebuild = true }) {
  if (!existsSync(app)) return [`There is no app at ${app}.`]
  const isMac = platform === 'mac', resources = join(app, isMac ? 'Contents/Resources' : 'resources'), archive = join(resources, 'app.asar'), problems = []
  if (!existsSync(archive)) return ['There is no app.asar.']

  const entries = listPackage(archive, {}).map((path) => slashes(path).replace(/^\//, '')), inside = (path) => path.split('/').join(sep)
  const files = entries.filter((path) => !('files' in statFile(archive, inside(path)))).sort(), isUnpacked = (path) => statFile(archive, inside(path)).unpacked === true
  for (const name of [...new Set(entries.map((path) => path.split('/')[0]))].sort()) if (!['dist', 'package.json'].includes(name)) problems.push(`app.asar holds ${name}, which does not belong in it.`)
  for (const file of files) if (file.startsWith('dist/') && NOT_FOR_PEOPLE.test(file)) problems.push(`app.asar holds ${file}, which people do not need.`)
  const { main } = JSON.parse(extractFile(archive, 'package.json').toString('utf8'))
  if (!files.includes(main)) problems.push(`app.asar does not hold ${main}, with which the app starts.`)

  if (dist) problems.push(...foreignIn({ files, main, packed: (file) => { const beside = join(`${archive}.unpacked`, file); return !isUnpacked(file) ? extractFile(archive, inside(file)) : existsSync(beside) ? readFileSync(beside) : undefined } }, { root, dist }))

  // The folder of the project lies in the home folder, but not on every computer.
  const places = [...new Set([...homes(), realpathSync(root)].flatMap((path) => [path, JSON.stringify(path).slice(1, -1), slashes(path), encodeURI(slashes(path))]))]
  const tells = (bytes) => places.some((place) => bytes.includes(place))
  const telling = files.filter((file) => !isUnpacked(file) && tells(extractFile(archive, inside(file))))
  if (telling.length) problems.push(`app.asar says where it was built: ${telling.join(', ')}.`)
  const unpacked = `${archive}.unpacked`
  for (const file of [...(isMac ? [join(app, 'Contents/Info.plist')] : []), ...filesIn(unpacked).map((f) => join(unpacked, f))]) if (existsSync(file) && tells(readFileSync(file))) problems.push(`${slashes(relative(app, file))} says where the app was built.`)

  const info = join(app, 'Contents/Info.plist')
  if (isMac && existsSync(info)) for (const [, key] of readFileSync(info, 'latin1').matchAll(/<key>(NS\w+UsageDescription|NSAllowsArbitraryLoads)<\/key>/g)) problems.push(`Contents/Info.plist holds ${key}, which the app does not need.`)

  const wire = await getCurrentFuseWire(isMac ? app : join(app, programOn(platform))), say = (on) => (on ? 'on' : 'off')
  for (const [name, wanted] of Object.entries(FUSES)) if ((wire[FuseV1Options[name]] === ON) !== wanted) problems.push(`The fuse ${name} is ${say(!wanted)}, and should be ${say(wanted)}.`)

  const addon = rebuild ? await wholeAddon() : new Map(filesIn(join(dist, 'addon')).filter((file) => !NOT_FOR_PEOPLE.test(file)).map((file) => [file, readFileSync(join(dist, 'addon', file))])), isAsBuilt = (file) => { const path = join(unpacked, ADDON, file); return existsSync(path) && readFileSync(path).equals(addon.get(file)) }
  for (const file of addon.keys()) if (!isAsBuilt(file)) problems.push(`Other programs cannot read ${ADDON}${file}: it is inside app.asar, missing or changed.`)
  for (const file of filesIn(unpacked)) {
    if (!file.startsWith(ADDON)) problems.push(`${file} lies outside of app.asar, where it can be changed.`)
    else if (!addon.has(file.slice(ADDON.length))) problems.push(`${file} does not belong in the add-on.`)
  }

  for (const name of ['LICENSE', 'THIRD-PARTY.md']) if (existsSync(join(root, name)) && !same(join(root, name), join(resources, name))) problems.push(`${name} is not in the app as the project has it.`)
  for (const name of ['LICENSE.electron.txt', 'LICENSES.chromium.html']) if (!existsSync(join(isMac ? resources : app, name))) problems.push(`${name} is missing.`)

  for (const name of ['app', 'app-update.yml', 'default_app.asar']) if (existsSync(join(resources, name))) problems.push(`${name} does not belong in the app.`)
  const texts = isMac ? [resources, join(app, 'Contents/Frameworks/Electron Framework.framework/Versions/A/Resources')] : [join(app, 'locales')]
  const foreign = [...new Set(texts.filter(existsSync).flatMap((folder) => readdirSync(folder)).filter((name) => /\.(lproj|pak)$/.test(name) && !ENGLISH.test(name) && !NO_TEXTS.test(name)))].sort()
  if (foreign.length) problems.push(`There are texts in other languages than English: ${foreign.join(', ')}.`)
  return problems
}

const SIGNED = { none: 'not signed', nameless: 'signed without a name', developer: 'signed by a developer', other: 'signed by somebody else' }
const keysIn = (plist) => [...plist.matchAll(/<key>(.*?)<\/key>/g)].map((m) => m[1]).sort()

/** What codesign said about the app and the parts in it, without any name. `entitlements` is only there for what runs as a program. */
export function readSignature({ parts, isWhole, isChecked }) {
  return {
    isWhole, isChecked,
    parts: parts.map(({ name, details, entitlements }) => ({
      name,
      signer: /^Signature=adhoc$/m.test(details) ? 'nameless' : /^Authority=Developer ID Application:/m.test(details) ? 'developer' : /^(Authority|Signature)=/m.test(details) ? 'other' : 'none',
      isHardened: /^CodeDirectory .*flags=\w+\([^)]*\bruntime\b/m.test(details),
      ...(entitlements === undefined ? {} : { may: keysIn(entitlements) }),
    })),
  }
}

/** Where a signature is not as `signing` in packages/desktop/package.mjs decided. */
export function signatureProblems({ parts, isWhole, isChecked }, { identity, hardenedRuntime, notarize }) {
  const wanted = identity === '-' ? 'nameless' : 'developer', needed = keysIn(readFileSync(join(import.meta.dirname, '../packages/desktop/entitlements.plist'), 'utf8'))
  return [
    ...(isWhole ? [] : ['The signature does not fit the app: something is missing or was changed.']),
    ...parts.flatMap(({ name, signer, isHardened, may }) => [
      ...(signer === wanted ? [] : [`${name} is ${SIGNED[signer]}, and should be ${SIGNED[wanted]}.`]),
      ...(signer === 'none' || !hardenedRuntime || isHardened ? [] : [`${name} runs without the hardened runtime.`]),
      ...(signer === 'none' || !may ? [] : [...needed.filter((k) => !may.includes(k)).map((k) => `${name} may not do ${k}, which it needs.`), ...may.filter((k) => !needed.includes(k)).map((k) => `${name} may do ${k}, which it does not need.`)]),
    ]),
    ...(notarize && !isChecked ? ['Apple has not checked the app.'] : []),
  ]
}

/** The first part is the app itself. */
export const signatureLine = ({ parts, isChecked }) => `${SIGNED[parts[0].signer].replace(/^./, (c) => c.toUpperCase())}. ${isChecked ? 'Checked' : 'Not checked'} by Apple.`

const run = (program, args) => new Promise((done, fail) => {
  execFile(program, args, { encoding: 'utf8', maxBuffer: 1e8 }, (error, stdout, stderr) => (error && typeof error.code !== 'number' ? fail(error) : done({ isFine: !error, stdout, stderr })))
})

/** Asks codesign about a Mac app. Apple is asked only when its ticket is in the app already. */
export async function signatureOf(app) {
  const frameworks = join(app, 'Contents/Frameworks'), inside = readdirSync(frameworks).filter((name) => /\.(app|framework)$/.test(name)).sort(), parts = []
  for (const path of [app, ...inside.map((name) => join(frameworks, name))]) {
    const { stderr } = await run('/usr/bin/codesign', ['-dvv', path])
    parts.push({ name: basename(path), details: stderr, ...(path.endsWith('.app') ? { entitlements: (await run('/usr/bin/codesign', ['-d', '--entitlements', '-', '--xml', path])).stdout } : {}) })
  }
  const { isFine: isWhole } = await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  return readSignature({ parts, isWhole, isChecked: existsSync(join(app, 'Contents/CodeResources')) && (await run('/usr/bin/xcrun', ['stapler', 'validate', app])).isFine })
}

export function readWords(words, platform) {
  const apps = words.filter((word) => !word.startsWith('-')), isRelease = words.includes('--release'), hasDist = words.includes('--dist')
  if (apps.length !== 1 || words.length > 1 + [isRelease, hasDist].filter(Boolean).length) throw new Error('Usage: node scripts/check-package.mjs <app> [--release] [--dist]')
  if (isRelease && platform !== 'mac') throw new Error(`--release is for the Mac: nothing is signed for ${platform}.`)
  return { app: apps[0], isRelease, hasDist }
}

async function main(words) {
  const platform = { darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform], { app, isRelease, hasDist } = readWords(words, platform), root = join(import.meta.dirname, '..'), problems = await listProblems(app, { platform, root, ...(hasDist ? { dist: join(root, 'packages/desktop/dist') } : {}) })
  if (platform === 'mac' && existsSync(app)) {
    const found = await signatureOf(app), isNameless = found.parts[0].signer === 'nameless' && !isRelease
    problems.push(...signatureProblems(found, isNameless ? { identity: '-', hardenedRuntime: false, notarize: false } : { hardenedRuntime: true, notarize: isRelease })); console.log(signatureLine(found))
  }
  console.log(problems.join('\n') || `${basename(app)} is as it should be.`)
  process.exitCode = problems.length ? 1 : 0
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) await main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1 })
