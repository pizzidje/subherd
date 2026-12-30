// Writes THIRD-PARTY.md: the licences of everything by others that is in what people get. `npm run notices` writes it, and
// `node scripts/notices.mjs --check` only says whether it is up to date. It builds every app into a temporary folder and
// takes the list from the bundlers' own results, so that a new package can't be forgotten. No network is needed.
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { register } from 'node:module'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { take } from './bundled/records.mjs'
import { filesOf } from './project-files.mjs'

const root = join(import.meta.dirname, '..')
/** Exactly these. Another one is a decision for a person, not a line here. */
const ALLOWED = ['0BSD', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MIT']

/** Also these, but only for files of their own in the Windows installer, never for what is built into the apps. */
const ALLOWED_IN_INSTALLER = [...ALLOWED, 'LGPL-2.1-or-later', 'Zlib']

/** The folders of the packages that these files belong to. A file of the project belongs to none, and one from anywhere else is an error. */
export function packagesOf(files, base = root) {
  const folders = files.flatMap((file) => {
    // What bundlers add has no place on the disk, only the bundler's name.
    const helper = file.match(/^\0(rolldown|vite)\//)?.[1]
    if (helper) return [join(base, 'node_modules', helper)]
    const path = isAbsolute(file) ? relative(base, file) : '..', parts = path.split(sep), at = parts.lastIndexOf('node_modules')
    if (file.includes('\0') || parts[0] === '..' || isAbsolute(path)) throw new Error(`Nobody knows where this comes from: ${file.replaceAll('\0', '')}`)
    return at < 0 ? [] : [join(base, ...parts.slice(0, at + (parts[at + 1].startsWith('@') ? 3 : 2)))]
  })
  return [...new Set(folders)].sort()
}

/** Name, version, licence and the whole text of it, with the package's NOTICE when it has one. */
export function aboutPackage(folder) {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  if (!ALLOWED.includes(license)) throw new Error(`${name} ${version} has a licence that is not on the list: ${JSON.stringify(license) ?? 'none'}`)
  const named = (pattern) => readdirSync(folder).filter((file) => pattern.test(file) && statSync(join(folder, file)).isFile()).sort()
    .map((file) => readFileSync(join(folder, file), 'utf8').replace(/\r\n?/g, '\n').trim()).filter(Boolean)
  const texts = named(/^(licen[cs]e|copying)([-.](?!m?js$|cjs$|json$).*)?$/i)
  if (!texts.length) throw new Error(`${name} ${version} comes without the text of its licence.`)
  return { name, version, licence: license, text: [...texts, ...named(/^notice([-.](md|txt))?$/i)].join('\n\n') }
}

/**
 * What the Windows installer holds besides, from a folder with parts.json and the texts. No bundler sees it, and it comes from
 * a download of electron-builder, so both are kept in the project.
 */
export function aboutInstaller(folder) {
  const texts = new Map(), { parts, unclear = [] } = JSON.parse(readFileSync(join(folder, 'parts.json'), 'utf8'))
  for (const { name, version, licence, copyright, texts: files, source } of parts) {
    if (!ALLOWED_IN_INSTALLER.includes(licence)) throw new Error(`${name} ${version} has a licence that is not on the list for the installer: ${JSON.stringify(licence) ?? 'none'}`)
    if (!copyright) throw new Error(`${name} ${version} comes without a copyright line.`)
    for (const file of files) texts.set(file, readFileSync(join(folder, file), 'utf8').replace(/\r\n?/g, '\n').trim())
    if (!files.length || files.some((file) => !texts.get(file))) throw new Error(`${name} ${version} comes without the text of its licence.`)
    if (licence.startsWith('LGPL') && !source?.length) throw new Error(`${name} ${version} does not say where its source is.`)
  }
  // For these nothing is claimed. All that is known has to be said instead.
  for (const one of unclear) for (const key of ['file', 'built', 'author', 'from', 'page', 'found']) if (!one[key]) throw new Error(`${one.name} has no clear licence, and its entry has no "${key}".`)
  return { parts, unclear, texts: [...texts].sort(([a], [b]) => (a < b ? -1 : 1)) }
}

/** The document, from the apps and what is in each, and from what only the Windows installer holds. */
export function write(products, { parts, unclear = [], texts } = { parts: [], texts: [] }) {
  const all = new Map()
  for (const { name, packages } of products) for (const one of packages) {
    const key = `${one.name} ${one.version}`
    all.set(key, { ...one, in: [...(all.get(key)?.in ?? []), name].sort() })
  }
  const sorted = [...all].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, one]) => one)
  const fence = (text) => '`'.repeat(Math.max(3, ...[...text.matchAll(/^`{3,}/gm)].map(([marks]) => marks.length + 1)))
  const windows = parts.length || unclear.length ? [
    '', '## In the installer for Windows', '',
    'The installer for Windows, and the uninstaller that it leaves beside the app, are made with NSIS and use plug-ins. Those are files of their own. Nothing of them is built into the app.',
    ...parts.flatMap(({ name, version, licence, copyright, note, texts: files, source }) => ['', `### ${name} ${version}`, '', ...(note ? [note, ''] : []), `- ${copyright}`, `- Licence: ${licence}, in full below under ${files.join(' and ')}`, ...(source ?? []).map((address) => `- Source: ${address}`)]),
    ...(unclear.length ? ['', '### Parts without a clear licence', '', 'These plug-ins are in the installer too. No text says for sure under which licence they are, so none is named here.'] : []),
    ...unclear.flatMap(({ name, file, built, author, from, page, found }) => ['', `#### ${name}`, '', `- Author: ${author}`, `- File: ${file}, built on ${built}. It names no version.`, `- From: ${from} of electron-builder, and ${page}`, `- Found: ${found}`]),
    ...texts.flatMap(([file, text]) => ['', `### ${file}`, '', `${fence(text)}text`, text, fence(text)]),
  ] : []
  return `${[
    '# Software by others', '',
    'Subherd is under the MIT licence, which is in the file `LICENSE`. Its mascots and icons were drawn for it. Parts of the packages below are built into it, or into its installers. Their licences and the names of their authors follow.', '',
    'The desktop app also contains Electron, which brings its own files: `LICENSE.electron.txt` for Electron, and `LICENSES.chromium.html` for Chromium and everything in it. Both lie in the folder of the installed app.', '',
    'This file is written by `npm run notices`. Changes by hand are lost.', '',
    '| Package | Version | Licence | In |', '| --- | --- | --- | --- |', ...sorted.map((one) => `| ${one.name} | ${one.version} | ${one.licence} | ${one.in.join(', ')} |`),
    ...sorted.flatMap((one) => ['', `## ${one.name} ${one.version}`, '', `${fence(one.text)}text`, one.text, fence(one.text)]),
    ...windows,
  ].join('\n')}\n`
}

/** Built files that no bundler reported and that are no copy of a file of the project. Data and texts don't count. */
export function unknownFiles(folder, reported, ours) {
  const known = new Set(reported.map((file) => realpathSync(file))), own = new Set(ours.map((file) => readFileSync(file, 'latin1')))
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && !/\.(json|md|map)$/.test(entry.name)).map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !known.has(realpathSync(file)) && !own.has(readFileSync(file, 'latin1'))).map((file) => relative(folder, file).split(sep).join('/')).sort()
}

/** Builds every app and gives what is in each. */
async function products() {
  // Build scripts of the project get a bundler that remembers. They need not know, and a new one can't forget to say so.
  const stand = Object.fromEntries(['esbuild', 'vite'].map((name) => [name, pathToFileURL(join(import.meta.dirname, 'bundled', `${name}.mjs`)).href]))
  register(`data:text/javascript,${encodeURIComponent(`
    const stand = ${JSON.stringify(stand)}, from = ${JSON.stringify(pathToFileURL(join(root, 'packages')).href)} + '/'
    export const resolve = (name, context, next) => (stand[name] && context.parentURL?.startsWith(from) && !context.parentURL.includes('/node_modules/') ? { url: stand[name], shortCircuit: true } : next(name, context))
  `)}`)
  const load = async (path, name) => (await import(pathToFileURL(join(root, 'packages', path)).href))[name]
  const apps = [
    ['npm package', await load('terminal/build.mjs', 'buildApp')], ['VS Code extension', await load('vscode/build.mjs', 'buildExtension')], ['Desktop app', await load('desktop/build.mjs', 'buildDesktop')],
    // The add-on by itself, as Claude Code installs it from the public repository.
    ...(existsSync(join(root, 'packages/addon/build.mjs')) ? [['Plugin', await load('addon/build.mjs', 'buildPlugin').then((buildPlugin) => (out) => buildPlugin({ out }))]] : []),
  ]
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'notices-'))), ours = filesOf(root).map((file) => join(root, file)), found = []
  try {
    for (const [i, [name, build]] of apps.entries()) {
      const out = join(scratch, String(i))
      await build(out)
      const { inputs, outputs } = take(), strange = unknownFiles(out, outputs, ours)
      if (!outputs.length) throw new Error(`${name}: the bundler said nothing about what it built.`)
      if (strange.length) throw new Error(`${name}: nobody knows what is in ${strange.join(', ')}.`)
      found.push({ name, packages: packagesOf(inputs).map(aboutPackage) })
    }
    // No bundler sees these: electron-builder puts scripts of its own into the .exe and the .deb. What else is
    // in the .exe is in the folder installer.
    found.push({ name: 'Installers for Windows and Linux', packages: [aboutPackage(join(root, 'node_modules/electron-builder'))] })
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 10 })
  }
  return found
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const file = join(root, 'THIRD-PARTY.md'), text = write(await products(), aboutInstaller(join(import.meta.dirname, 'installer')))
  if (process.argv[2] !== '--check') writeFileSync(file, text)
  else if (existsSync(file) && readFileSync(file, 'utf8') === text) console.log('THIRD-PARTY.md is up to date.')
  else { console.log('THIRD-PARTY.md is not up to date. Run: npm run notices'); process.exitCode = 1 }
}
