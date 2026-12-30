import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, expect, test } from 'vitest'
import { REPOSITORY } from '../src/brand.js'
import { aboutInstaller, aboutPackage, packagesOf, unknownFiles, write } from '../../../scripts/notices.mjs'

const root = join(import.meta.dirname, '../../..')
const made: string[] = []
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })

/** A made-up project with these files. */
function project(files: Record<string, string | object>): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'notices-'))); made.push(dir)
  for (const [path, content] of Object.entries(files)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), typeof content === 'string' ? content : JSON.stringify(content)) }
  return dir
}
const PACKAGE = { 'node_modules/a/package.json': { name: 'a', version: '1.2.3', license: 'MIT' }, 'node_modules/a/LICENSE': 'You may use a.\n' }
const about = (files: Record<string, string | object>) => aboutPackage(join(project({ ...PACKAGE, ...files }), 'node_modules/a'))

test('THIRD-PARTY.md in the root is what the script writes now, and it is the same each time', () => {
  const run = () => spawnSync(process.execPath, [join(root, 'scripts/notices.mjs'), '--check'], { encoding: 'utf8' })
  for (const { status, stdout, stderr } of [run(), run()]) expect([stdout.trim(), stderr.trim(), status]).toEqual(['THIRD-PARTY.md is up to date.', '', 0])
}, 120_000)

test('it names what the bundlers put in, for the app in which it is', () => {
  const text = readFileSync(join(root, 'THIRD-PARTY.md'), 'utf8')
  expect(text).toMatch(/^\| react-dom \| [\d.]+ \| MIT \| Desktop app, VS Code extension \|$/m)
  for (const name of ['string-width', 'strip-ansi', 'ansi-regex', 'get-east-asian-width']) expect(text).toMatch(new RegExp(`^\\| ${name} \\| [\\d.]+ \\| MIT \\| .*npm package.* \\|$`, 'm'))
  // Only used for building and testing.
  for (const name of ['typescript', 'vitest', 'happy-dom', 'playwright']) expect(text).not.toContain(`| ${name} |`)
  expect(text).toContain('LICENSES.chromium.html')
  // Its scripts are in the .exe and the .deb, where no bundler sees them.
  expect(text).toMatch(/^\| electron-builder \| [\d.]+ \| MIT \| Installers for Windows and Linux \|$/m)
})

test('a file belongs to the innermost package around it, and files of the project to none', () => {
  const dir = project({ ...PACKAGE, 'packages/x/src/a.ts': '' }), at = (path: string) => join(dir, path)
  expect(packagesOf([at('packages/x/src/a.ts'), at('node_modules/a/i.js'), at('node_modules/a/node_modules/@s/b/lib/i.js'), at('node_modules/a/j.js')], dir)).toEqual([at('node_modules/a'), at('node_modules/a/node_modules/@s/b')])
})
test('a part whose origin nobody knows stops everything', () => {
  const dir = project({ 'packages/x/a.ts': '' })
  for (const file of ['\0virtual:something', join(dirname(dir), 'elsewhere.js'), 'react']) expect(() => packagesOf([file], dir), file).toThrow(/^Nobody knows where this comes from: /)
})

test.each(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Apache-2.0'])('%s is a licence that may be in it', (license) => {
  expect(about({ 'node_modules/a/package.json': { name: 'a', version: '1.2.3', license } })).toMatchObject({ name: 'a', version: '1.2.3', licence: license, text: 'You may use a.' })
})
test.each(['LGPL-2.1', 'LGPL-2.1-or-later', 'Zlib', 'GPL-3.0', 'MPL-2.0', 'CC0-1.0', '(MIT OR GPL-3.0)', 'SEE LICENSE IN x', '', undefined, { type: 'MIT' }, 'mit'])('%j is not, and stops everything', (license) => {
  expect(() => about({ 'node_modules/a/package.json': { name: 'a', version: '1.2.3', license } })).toThrow(/^a 1\.2\.3 has a licence that is not on the list: /)
})
test('a package without the text of its licence stops everything', () => {
  const dir = project({ 'node_modules/a/package.json': PACKAGE['node_modules/a/package.json'], 'node_modules/a/license.js': 'x' })
  expect(() => aboutPackage(join(dir, 'node_modules/a'))).toThrow('a 1.2.3 comes without the text of its licence.')
  writeFileSync(join(dir, 'node_modules/a/LICENSE'), ' \n'); expect(() => aboutPackage(join(dir, 'node_modules/a'))).toThrow('a 1.2.3 comes without the text of its licence.')
})
test('the text is found under each usual name, and a NOTICE comes along', () => {
  for (const name of ['license', 'LICENCE.md', 'License.txt', 'COPYING', 'LICENSE-MIT']) {
    const dir = project({ 'node_modules/a/package.json': PACKAGE['node_modules/a/package.json'], [`node_modules/a/${name}`]: 'Do as you like.\r\n' })
    expect(aboutPackage(join(dir, 'node_modules/a')).text, name).toBe('Do as you like.')
  }
  expect(about({ 'node_modules/a/NOTICE': 'Made by A.' }).text).toBe('You may use a.\n\nMade by A.')
})

test('each package stands there once, sorted, with where it is and its whole text', () => {
  const b = { name: 'b', version: '2.0.0', licence: 'ISC', text: 'Text of b with\n```\na fence' }, a = { name: 'a', version: '1.0.0', licence: 'MIT', text: 'Text of a' }
  const text = write([{ name: 'Two', packages: [b, a] }, { name: 'One', packages: [{ ...b }] }])
  expect(text.match(/^\|.*/gm)).toEqual(['| Package | Version | Licence | In |', '| --- | --- | --- | --- |', '| a | 1.0.0 | MIT | Two |', '| b | 2.0.0 | ISC | One, Two |'])
  expect(text).toContain('\n## a 1.0.0\n\n```text\nText of a\n```\n'); expect(text).toContain('\n## b 2.0.0\n\n````text\nText of b with\n```\na fence\n````\n'); expect(text.endsWith('\n')).toBe(true)
})

test('a built file that no bundler reported, and that is none of the project, is found', () => {
  const dir = project({ 'packages/x/hook.mjs': 'ours', 'out/main.js': 'built', 'out/hook.mjs': 'ours', 'out/deep/strange.js': 'copied from somewhere', 'out/font.woff2': 'x', 'out/main.js.map': '{}', 'out/data.json': '{}' })
  expect(unknownFiles(join(dir, 'out'), [join(dir, 'out/main.js')], ['packages/x/hook.mjs'].map((f) => join(dir, f)))).toEqual(['deep/strange.js', 'font.woff2'])
})

/** What is in the Windows installer, as scripts/installer says it. */
const PARTS = JSON.parse(readFileSync(join(root, 'scripts/installer/parts.json'), 'utf8')) as { checkedWith: string; archives: Record<string, string>; parts: { name: string; plugins: string[] }[]; unclear: { name: string; from: string; plugins: string[] }[]; unused: Record<string, string> }
const PART = { name: 'P', version: '1', licence: 'LGPL-2.1-or-later', copyright: 'Copyright (C) P', texts: ['a.txt'], source: ['https://example.com/p'], plugins: ['P'] }
const installer = (part: object, texts: Record<string, string> = { 'a.txt': 'You may.\n' }) => aboutInstaller(project({ 'parts.json': { parts: [{ ...PART, ...part }] }, ...texts }))
test('a plug-in of the Windows installer may be under the LGPL or the licence of zlib, and nothing else that is not allowed in the apps', () => {
  for (const licence of ['LGPL-2.1-or-later', 'Zlib', 'MIT']) expect(installer({ licence }).parts).toMatchObject([{ name: 'P', licence }])
  for (const licence of ['GPL-2.0', 'LGPL-3.0', 'CPL-1.0', 'Freeware', '', undefined]) expect(() => installer({ licence }), licence).toThrow(/^P 1 has a licence that is not on the list for the installer: /)
})
test('one of them without a copyright line, a text or, under the LGPL, its source stops everything', () => {
  expect(() => installer({ copyright: '' })).toThrow('P 1 comes without a copyright line.'); expect(() => installer({ texts: [] })).toThrow('P 1 comes without the text of its licence.'); expect(() => installer({}, { 'a.txt': ' \n' })).toThrow('P 1 comes without the text of its licence.')
  for (const source of [[], undefined]) expect(() => installer({ source })).toThrow('P 1 does not say where its source is.'); expect(installer({ licence: 'Zlib', source: undefined }).parts).toHaveLength(1)
})
test('they stand under a heading of their own, and a text that several have stands there once', () => {
  const both = aboutInstaller(project({ 'parts.json': { parts: [PART, { ...PART, name: 'Q', texts: ['b.txt', 'a.txt'] }] }, 'a.txt': 'You may.\n', 'b.txt': 'Of Q.\r\n' })), text = write([{ name: 'One', packages: [{ name: 'a', version: '1.0.0', licence: 'MIT', text: 'Text of a' }] }], both)
  expect(text.match(/^#+ .*/gm)).toEqual(['# Software by others', '## a 1.0.0', '## In the installer for Windows', '### P 1', '### Q 1', '### a.txt', '### b.txt']); expect(text.match(/You may\./g)).toHaveLength(1); expect(text).toContain('```text\nOf Q.\n```'); expect(text.match(/^\|.*/gm)).toHaveLength(3)
  expect(text).toContain('Source: https://example.com/p')
  const real = readFileSync(join(root, 'THIRD-PARTY.md'), 'utf8'), [apps, windows] = real.split('\n## In the installer for Windows\n') as [string, string]
  expect(apps).not.toMatch(/LGPL|StdUtils|Nsis7z/); for (const { name } of PARTS.parts) expect(windows).toContain(`\n### ${name} `); expect(windows).toContain('GNU LESSER GENERAL PUBLIC LICENSE')
})
/** The names in a packed source, which is a plain tar inside. */
function namesIn(file: string): string[] {
  const tar = gunzipSync(readFileSync(file)), names: string[] = [], text = (at: number, length: number) => tar.toString('latin1', at, at + length).replace(/\0.*$/s, '')
  for (let at = 0; text(at, 100); at += 512 + Math.ceil(parseInt(text(at + 124, 12), 8) / 512) * 512) names.push([text(at + 345, 155), text(at, 100)].filter(Boolean).join('/'))
  return names.filter((name) => !name.endsWith('/'))
}
test('the whole source of what is under the LGPL lies in the project, and no program that somebody else made', () => {
  const folder = join(root, 'scripts/installer/sources'), OURS = `${REPOSITORY}/blob/main/scripts/installer/sources/`, page = readFileSync(join(folder, 'README.md'), 'utf8'), third = readFileSync(join(root, 'THIRD-PARTY.md'), 'utf8')
  const kept = (PARTS.parts as { name: string; licence: string; source: string[] }[]).filter(({ licence }) => licence.startsWith('LGPL')).map(({ source }) => source.filter((address) => address.startsWith(OURS)).map((address) => address.slice(OURS.length))); expect(kept).toEqual([['StdUtils-1.14-sources.tar.gz'], ['7z1900-src.7z', 'Nsis7z-19.00-sources.tar.gz']])
  expect(readdirSync(folder).sort()).toEqual([...kept.flat(), 'README.md'].sort()); for (const name of kept.flat()) { expect(page).toContain(`    ${createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')}  ${name}\n`); expect(third).toContain(`- Source: ${OURS}${name}\n`) }
  const [utils, plugin] = ['StdUtils-1.14-sources.tar.gz', 'Nsis7z-19.00-sources.tar.gz'].map((name) => namesIn(join(folder, name))) as [string[], string[]]
  expect(utils).toEqual(expect.arrayContaining(['LGPL.txt', 'Contrib/StdUtils/src/StdUtils.cpp', 'Contrib/StdUtils/StdUtils.vcxproj'])); expect(plugin).toEqual(expect.arrayContaining(['Contrib/nsis7z/DOC/nsis7z.txt', 'Contrib/nsis7z/CPP/7zip/Bundles/Nsis7z/nsis7z.cpp', 'Contrib/nsis7z/CPP/7zip/UI/NSIS/Main.cpp']))
  expect([...utils, ...plugin].filter((name) => /\.(?:exe|dll|com|sys|ocx|msi|scr)$|msvcrt/i.test(name))).toEqual([])
  // What it says about the source has to be true of the plug-in that is in the installer.
  const { note } = PARTS.parts.find(({ name }) => name === 'Nsis7z') as { note?: string }; expect(note).not.toMatch(/earlier/); expect(readFileSync(join(root, 'scripts/installer/Nsis7z.txt'), 'utf8')).toContain('7-Zip Copyright (C) 1999-2019 Igor Pavlov.')
})
const UNCLEAR = { name: 'U', file: 'U.dll', built: '2016-06-24', author: 'Somebody', from: 'made-up-1.0', page: 'https://example.com/u', found: 'The page says only "Freeware".', plugins: ['U'], decision: { date: '', sentence: '' } }
const unclear = (...parts: object[]) => aboutInstaller(project({ 'parts.json': { parts: [PART], unclear: parts }, 'a.txt': 'You may.\n' }))
test('a part without a clear licence is named with what was found, and no licence is claimed for it', () => {
  const text = write([], unclear(UNCLEAR)), [before, after] = text.split('\n### Parts without a clear licence\n') as [string, string]
  expect(text.match(/^#+ .*/gm)).toEqual(['# Software by others', '## In the installer for Windows', '### P 1', '### Parts without a clear licence', '#### U', '### a.txt']); expect(before).not.toContain('Somebody')
  const own = after.split('\n### ')[0]!; for (const said of ['Somebody', 'U.dll', '2016-06-24', 'made-up-1.0', 'https://example.com/u', 'The page says only "Freeware".']) expect(own).toContain(said); expect(own).not.toMatch(/^- Licence:/m)
  // What the maintainer decided is for the release, and changes nothing here.
  expect(write([], unclear({ ...UNCLEAR, decision: { date: '2026-01-02', sentence: 'It stays.' } }))).toBe(text); expect(write([], unclear())).not.toContain('Parts without')
  const real = readFileSync(join(root, 'THIRD-PARTY.md'), 'utf8').split('\n### Parts without a clear licence\n')[1]!.split('\n### ')[0]!; expect(real.match(/^#### .*/gm)).toEqual(PARTS.unclear.map(({ name }) => `#### ${name}`)); expect(real).not.toMatch(/^- Licence:|zlib|footer/im)
})
test('a part without a clear licence that leaves out what is known about it stops everything', () => {
  for (const key of ['file', 'built', 'author', 'from', 'page', 'found']) expect(() => unclear({ ...UNCLEAR, [key]: '' }), key).toThrow(`U has no clear licence, and its entry has no "${key}".`)
})
test('the list of plug-ins fits the electron-builder that is installed, and how the installer is made', () => {
  const builder = join(root, 'node_modules/app-builder-lib'), again = 'Look again at what gets into the Windows installer, and then at scripts/installer/parts.json'
  expect(JSON.parse(readFileSync(join(builder, 'package.json'), 'utf8')).version, again).toBe(PARTS.checkedWith)
  // The two archives with NSIS and the plug-ins, each with how its sum begins. A whole one would look like a secret in the export.
  const tools = readFileSync(join(builder, 'out/toolsets/windows.js'), 'utf8'); expect(Object.fromEntries([...tools.matchAll(/\("(nsis-[\w.-]+)", "\1\.7z", "([0-9a-f]{16})[0-9a-f]{48}"\)/g)].map(([, name, sum]) => [name, sum])), again).toEqual(PARTS.archives)
  for (const { from } of PARTS.unclear) expect(Object.keys(PARTS.archives), again).toContain(from)
  const templates = join(builder, 'templates/nsis'), called = new Set(readdirSync(templates, { recursive: true, encoding: 'utf8' }).filter((file) => /\.ns[hi]$/.test(file)).flatMap((file) => [...readFileSync(join(templates, file), 'utf8').matchAll(/^[ \t]*([A-Za-z_]\w*)::\w+/gm)].map(([, name]) => name!)))
  expect([...called].sort(), again).toEqual([...PARTS.parts.flatMap(({ plugins }) => plugins), ...PARTS.unclear.flatMap(({ plugins }) => plugins), ...Object.keys(PARTS.unused)].sort())
  // Other settings would bring other plug-ins, and a script of our own could too.
  const settings = JSON.parse(readFileSync(join(root, 'packages/desktop/electron-builder.json'), 'utf8')); expect(settings.win.target).toEqual(['nsis']); expect(settings.toolsets).toBeUndefined()
  expect(settings.nsis, again).toEqual({ oneClick: true, perMachine: false, packElevateHelper: false, deleteAppDataOnUninstall: false, differentialPackage: false, include: 'installer.nsh' }); expect(readFileSync(join(root, 'packages/desktop/installer.nsh'), 'utf8')).not.toContain('::')
})
