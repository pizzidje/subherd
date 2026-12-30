// Says what is not ready for a release yet, one line for each thing: node scripts/release-check.mjs [folder of the project]
// It ends with 1 when there is something. It needs nothing but Node and git, and no network.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { filesOf } from './project-files.mjs'

/** Further checks, for a copy of the project that has some of its own. */
const { problems = () => [] } = existsSync(join(import.meta.dirname, 'only-here.mjs')) ? await import('./only-here.mjs') : {}

const PLUGIN = 'packages/addon/.claude-plugin/plugin.json', TERMINAL = 'packages/terminal/package.json', EXTENSION = 'packages/vscode/package.json'
const DESKTOP_ICONS = ['icns', 'ico', 'png'].map((type) => `packages/desktop/icons/icon.${type}`)
const BRAND = 'packages/engine/src/brand.ts', INSTALLER = 'scripts/installer/parts.json'
/** What the VS Code Marketplace asks for. */
const SMALLEST_ICON = 128

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** One line when the manifests don't all say the same. */
function differences(what, manifests, key) {
  const files = Map.groupBy(manifests.filter(([, m]) => m[key] && typeof m[key] === 'string'), ([, m]) => m[key])
  return files.size < 2 ? [] : [`The ${what} differ: ${[...files].map(([value, all]) => `${value} (${all.map(([file]) => file).join(', ')})`).join(', ')}.`]
}

const isVersion = (version) => typeof version === 'string' && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/.test(version)

/** Where a package of the project asks for another one in a version that this one doesn't have. */
function wrongRequests(manifests) {
  const versions = new Map(manifests.map(([, m]) => [m.name, m.version]))
  return manifests.flatMap(([file, m]) => ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((kind) => Object.entries(m[kind] ?? {}))
    .filter(([name, version]) => versions.has(name) && versions.get(name) !== version).map(([name, version]) => `${file} asks for ${name} ${version}, which is ${versions.get(name)}.`))
}

/** Whether a file begins as its kind does, and has more than that. */
const BEGINNINGS = { icns: Buffer.from('icns'), ico: Buffer.from([0, 0, 1, 0]), png: Buffer.from('\x89PNG\r\n\x1a\n', 'latin1') }
function isPicture(path) {
  const bytes = readFileSync(path), beginning = BEGINNINGS[path.split('.').at(-1)]
  return bytes.length > beginning.length && bytes.subarray(0, beginning.length).equals(beginning)
}

function isIcon(path) {
  if (!isFile(path)) return false
  const bytes = readFileSync(path)
  return bytes.length > 24 && bytes.toString('latin1', 1, 4) === 'PNG' && bytes.readUInt32BE(16) >= SMALLEST_ICON && bytes.readUInt32BE(16) === bytes.readUInt32BE(20)
}

/** The text of a constant that is put together from quoted texts and other constants of the same file. Nothing else is understood. */
function textOf(source, name, depth = 0) {
  const made = depth < 5 && source.match(new RegExp(`^(?:export )?const ${name}\\b[^=\\n]*=\\s*(.+?);?\\s*$`, 'm'))?.[1]
  return made ? made.split(/\s*\+\s*/).map((part) => (/^\w+$/.test(part) ? textOf(source, part, depth + 1) : part.replace(/^(['"`])(.*)\1$/, '$2').replace(/\$\{(\w+)\}/g, (_, other) => textOf(source, other, depth + 1)))).join('') : ''
}
const hasAddress = (root) => isFile(join(root, BRAND)) && textOf(readFileSync(join(root, BRAND), 'utf8'), 'RELEASES').startsWith('https://')

/** Whether the maintainer wrote down a day and a sentence. */
const isDecided = ({ date, sentence } = {}) => typeof sentence === 'string' && sentence.trim() !== '' && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date)
/** Parts of the Windows installer whose licence nobody could make out, and about which nothing is decided. */
function undecidedParts(root) {
  let unclear
  try { ({ unclear } = JSON.parse(readFileSync(join(root, INSTALLER), 'utf8'))) } catch { /* said below */ }
  if (!Array.isArray(unclear) || !unclear.every((part) => part?.name)) return [`${INSTALLER} is missing or can't be read.`]
  return unclear.filter(({ decision }) => !isDecided(decision ?? {})).map(({ name }) => `${name} goes into the Windows installer, and nobody knows its licence for sure. Decide one of three: keep it and say so openly, replace it with something else, or publish Windows as a zip without an installer. To keep it, write the date and a sentence into its "decision" in ${INSTALLER}. Otherwise take it out of the installer first, and then out of that list.`)
}

/** Everything that is not ready, in plain sentences. */
export function notReady(root) {
  const missing = [], workspaces = filesOf(root).flatMap((file) => file.match(/^packages\/[^/]+(?=\/)/) ?? []).map((folder) => `${folder}/package.json`)
  const manifests = [...new Set([...workspaces, PLUGIN, TERMINAL, EXTENSION])].sort().flatMap((file) => {
    let manifest
    try { manifest = JSON.parse(readFileSync(join(root, file), 'utf8')) } catch { /* said below */ }
    if (manifest && typeof manifest === 'object' && !Array.isArray(manifest)) return [[file, manifest]]
    missing.push(`${file} is missing or can't be read.`); return []
  })
  const extension = manifests.find(([file]) => file === EXTENSION)?.[1], others = manifests.filter(([file]) => file !== EXTENSION)
  const published = manifests.filter(([file]) => [PLUGIN, TERMINAL, EXTENSION].includes(file))
  // The package for npm and the .vsix are built with a copy of each of these from the root.
  const textOfFile = (file) => (isFile(join(root, file)) ? readFileSync(join(root, file), 'utf8').trim() : ''), lacks = (file) => textOfFile(file) === ''
  const isMit = /^MIT License\s+Copyright \(c\) \d{4}\S* \S.*\s+Permission is hereby granted, free of charge,/.test(textOfFile('LICENSE'))
  const forNpm = ['LICENSE', 'THIRD-PARTY.md'].filter(lacks), forExtension = ['LICENSE', 'THIRD-PARTY.md', 'CHANGELOG.md'].filter(lacks)
  const icon = extension?.icon && `packages/vscode/${extension.icon}`
  return [
    ...problems(root, filesOf(root)), ...missing,
    ...others.filter(([, m]) => !m.version).map(([file]) => `${file} has no version.`), ...others.filter(([, m]) => m.version && !isVersion(m.version)).map(([file]) => `${file} has a version that is none.`), ...differences('versions', others, 'version'), ...wrongRequests(manifests),
    // The Marketplace takes no suffix, so this one may be another number.
    ...(extension && !(isVersion(extension.version) && !extension.version.includes('-')) ? [`${EXTENSION} needs a version of three numbers.`] : []),
    ...(lacks('LICENSE') ? ['There is no LICENSE file with a text.'] : isMit ? [] : ['LICENSE is not the text of MIT with the year and the name of the author.']), ...forNpm.map((file) => `The npm package would have no ${file}.`), ...forExtension.map((file) => `The extension would have no ${file}.`),
    ...published.filter(([, m]) => !m.license || typeof m.license !== 'string').map(([file]) => `${file} names no licence.`), ...differences('licences', published, 'license'), ...undecidedParts(root),
    ...(extension && !/^[a-z0-9][a-z0-9-]*$/i.test(typeof extension.publisher === 'string' ? extension.publisher : '') ? [`${EXTENSION} names no publisher.`] : []),
    ...(extension && !icon ? [`${EXTENSION} names no icon.`] : []),
    ...(icon && !isIcon(join(root, icon)) ? [`${icon} is not a square PNG of at least ${SMALLEST_ICON} pixels.`] : []),
    ...DESKTOP_ICONS.flatMap((file) => (!isFile(join(root, file)) ? [`${file} is missing.`] : isPicture(join(root, file)) ? [] : [`${file} is empty or no picture of its kind.`])),
    ...(hasAddress(root) ? [] : [`${BRAND} has no address for new versions that begins with https://.`]),
  ]
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const lines = notReady(resolve(process.argv[2] ?? join(import.meta.dirname, '..')))
  console.log(lines.join('\n') || 'Ready for a release.')
  process.exitCode = lines.length ? 1 : 0
}
