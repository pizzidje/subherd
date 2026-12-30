// What a release on GitHub does step by step, without GitHub: its answers are made up, and so are all projects, files and keys.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { addonProblems, blobId } from '../../../scripts/release/addon.mjs'
import { giveApp, takeApp } from '../../../scripts/release/app.mjs'
import { branchProblems } from '../../../scripts/release/branches.mjs'
import { makeDraft } from '../../../scripts/release/draft.mjs'
import { environmentProblems } from '../../../scripts/release/environments.mjs'
import { expectMode } from './helpers.js'
import { electronFor } from '../../../scripts/release/electron.mjs'
import { addressProblems } from '../../../scripts/release/addresses.mjs'
import { checkSums, collect, namesFor, sumsOf, writeSums } from '../../../scripts/release/files.mjs'
import { asker } from '../../../scripts/release/github.mjs'
import { notesFor } from '../../../scripts/release/notes.mjs'
import { placeholder } from '../../../scripts/release/placeholder.mjs'
import { checkAgainst } from '../../../scripts/release/sums.mjs'
import { compareVersions, versionsOf } from '../../../scripts/release/project.mjs'
import { fetchFile, releaseProblems, tagFor } from '../../../scripts/release/published.mjs'
import { tagProblems } from '../../../scripts/release/tag.mjs'
import { setVersion } from '../../../scripts/set-version.mjs'

const made: string[] = []
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })
const folderWith = (files: Record<string, string | object>) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-')); made.push(dir)
  for (const [path, content] of Object.entries(files)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`) }
  return dir
}
const PLUGIN = 'packages/addon/.claude-plugin/plugin.json'
const project = (version = '1.0.0-beta.1', more: Record<string, string | object> = {}) => folderWith({
  'packages/engine/package.json': { name: '@subherd/engine', version }, 'packages/terminal/package.json': { name: '@subherd/terminal', version, repository: { type: 'git', url: 'git+https://github.com/somebody/subherd.git' }, dependencies: { '@subherd/engine': version, other: '^9.0.0' } },
  'packages/vscode/package.json': { name: 'subherd', version: '0.9.0' }, [PLUGIN]: { name: 'subherd', version }, '.claude-plugin/marketplace.json': { plugins: [{ source: './plugin' }] }, ...more,
})
const REPOSITORY = 'somebody/subherd'

/** GitHub with these answers. Anything else isn't there. */
const github = (answers: Record<string, unknown>) => { const asked: string[] = []; return { asked, ask: async (path: string) => { asked.push(path); return answers[path] } } }

test('the versions and the place of the project come from the manifests', () => {
  expect(versionsOf(project())).toEqual({ version: '1.0.0-beta.1', extension: '0.9.0', repository: REPOSITORY })
})

test('versions are compared as npm and the stores do', () => {
  const inOrder = ['0.9.0', '1.0.0-alpha', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.10', '1.0.0-beta.x', '1.0.0-rc.1', '1.0.0', '1.0.1-beta.1', '1.0.9', '1.0.10', '1.1.0', '2.0.0']
  for (const [i, a] of inOrder.entries()) for (const [j, b] of inOrder.entries()) expect(Math.sign(compareVersions(a, b)), `${a} and ${b}`).toBe(Math.sign(i - j))
})

test('the tag has to be the version in every manifest', () => {
  expect(tagProblems('v1.0.0-beta.1', project())).toEqual([])
  for (const tag of ['v1.0.0', 'v1.0.0-beta.2', '1.0.0-beta.1', 'V1.0.0-beta.1', 'v1.0.0-beta.1 ', 'v', '', undefined, 'v1.0.0-beta.1\nx']) expect(tagProblems(tag, project()), String(tag)).not.toEqual([])
  expect(tagProblems('v1.0.0-beta.1', project('1.0.0-beta.1', { [PLUGIN]: { version: '0.9.9' } }))).toEqual([`The tag is v1.0.0-beta.1, but ${PLUGIN} has the version 0.9.9.`])
})
test('a tag that is no version is not repeated, because it could hold anything', () => { expect(tagProblems('v1;::set-env', project()).join()).not.toContain('set-env') })

test('one command sets the version everywhere, and leaves the rest of each file as it was', () => {
  const lock = { name: 'x', lockfileVersion: 3, packages: { '': { name: 'x' }, 'packages/engine': { version: '1.0.0-beta.1' }, 'packages/terminal': { version: '1.0.0-beta.1', dependencies: { '@subherd/engine': '1.0.0-beta.1', other: '^9.0.0' } }, 'packages/vscode': { name: 'subherd', version: '0.9.0' }, 'node_modules/other': { version: '1.0.0-beta.1' } } }
  const dir = project('1.0.0-beta.1', { 'package-lock.json': lock, 'packages/one-line/package.json': '{ "name": "@subherd/one", "version": "1.0.0-beta.1", "private": true }\n' })
  setVersion(dir, '0.0.0-try', '0.0.0')
  expect(tagProblems('v0.0.0-try', dir)).toEqual([]); expect(versionsOf(dir)).toMatchObject({ version: '0.0.0-try', extension: '0.0.0' })
  const read = (file: string) => readFileSync(join(dir, file), 'utf8'), terminal = JSON.parse(read('packages/terminal/package.json')); expect(terminal.dependencies).toEqual({ '@subherd/engine': '0.0.0-try', other: '^9.0.0' })
  expect(read('packages/one-line/package.json')).toBe('{ "name": "@subherd/one", "version": "0.0.0-try", "private": true }\n')
  const { packages } = JSON.parse(read('package-lock.json')); expect(packages['packages/terminal']).toEqual({ version: '0.0.0-try', dependencies: { '@subherd/engine': '0.0.0-try', other: '^9.0.0' } }); expect(packages['packages/vscode'].version).toBe('0.0.0'); expect(packages['node_modules/other'].version).toBe('1.0.0-beta.1')
})
test('a version that is none changes nothing', () => {
  const dir = project(), before = readFileSync(join(dir, PLUGIN), 'utf8')
  for (const [version, extension] of [['1.0', '0.9.0'], ['v1.0.0', '0.9.0'], ['1.0.0', '0.9.0-beta.1'], ['1.0.0', undefined], [undefined, undefined]] as const) expect(() => setVersion(dir, version, extension)).toThrow()
  expect(readFileSync(join(dir, PLUGIN), 'utf8')).toBe(before)
})

const VERSIONS = { version: '1.0.0-beta.1', extension: '0.9.0', repository: REPOSITORY }, NAMES = namesFor(VERSIONS)
const all = () => folderWith(Object.fromEntries(NAMES.map((name) => [name, `made-up ${name}`])))
test('a release has these files', () => {
  expect(NAMES).toEqual(['Subherd-1.0.0-beta.1-linux-amd64.deb', 'Subherd-1.0.0-beta.1-mac-arm64.dmg', 'Subherd-1.0.0-beta.1-mac-x64.dmg', 'Subherd-1.0.0-beta.1-windows-x64.exe', 'subherd-0.9.0.vsix', 'subherd-1.0.0-beta.1.tgz'])
})
test('the names are those that electron-builder gives', () => {
  const settings = JSON.parse(readFileSync(join(import.meta.dirname, '../../desktop/electron-builder.json'), 'utf8')), named = (key: string, arch: string, ext: string) => settings[key].artifactName.replace('${productName}', settings.productName).replace('${version}', VERSIONS.version).replace('${arch}', arch).replace('${ext}', ext)
  expect(NAMES).toEqual(expect.arrayContaining([named('mac', 'arm64', 'dmg'), named('mac', 'x64', 'dmg'), named('win', 'x64', 'exe'), named('linux', 'amd64', 'deb')]))
})
test('SHA256SUMS lists every file, in the form that shasum -c reads', () => {
  const dir = all(); writeSums(dir, NAMES)
  const lines = readFileSync(join(dir, 'SHA256SUMS'), 'utf8').split('\n'); expect(lines.pop()).toBe(''); expect(lines).toHaveLength(NAMES.length)
  expect(lines[0]).toBe(`${createHash('sha256').update(`made-up ${NAMES[0]}`).digest('hex')}  ${NAMES[0]}`); expect(checkSums(dir, NAMES)).toBeUndefined()
})
test('a file that is missing, empty or does not belong there stops the release', () => {
  const less = all(); rmSync(join(less, NAMES[1]!)); expect(() => writeSums(less, NAMES)).toThrow(`${NAMES[1]} is missing.`)
  const more = all(); writeFileSync(join(more, 'more.txt'), 'x'); expect(() => writeSums(more, NAMES)).toThrow('more.txt does not belong here.')
  const empty = all(); writeFileSync(join(empty, NAMES[2]!), ''); expect(() => writeSums(empty, NAMES)).toThrow(`${NAMES[2]} is empty.`)
})
test('a changed file, and one that the list lacks or has twice, is noticed before anything is uploaded', () => {
  const dir = all(), [name] = NAMES; writeSums(dir, NAMES); const list = readFileSync(join(dir, 'SHA256SUMS'), 'utf8')
  writeFileSync(join(dir, name!), 'changed'); expect(() => checkSums(dir, [name!])).toThrow(`${name} is not the file that was built.`); writeFileSync(join(dir, name!), `made-up ${name}`)
  writeFileSync(join(dir, 'SHA256SUMS'), list.split('\n').slice(1).join('\n')); expect(() => checkSums(dir, [name!])).toThrow(`SHA256SUMS does not name ${name} once.`)
  writeFileSync(join(dir, 'SHA256SUMS'), `${'0'.repeat(64)}  ${name}\n${list}`); expect(() => checkSums(dir, [name!])).toThrow('once')
  writeFileSync(join(dir, 'SHA256SUMS'), 'anything'); expect(() => checkSums(dir, [name!])).toThrow('once')
})

const jsonSums = (dir: string, names: string[]) => JSON.stringify(sumsOf(dir, names))
const PARTS = { mac: [NAMES[1]!, NAMES[2]!], windows: [NAMES[3]!], linux: [NAMES[0]!], packages: [NAMES[4]!, NAMES[5]!] }
/** What the four jobs hand on, each in a folder of its own, with the sums that each job gave. */
const handed = () => {
  const dir = folderWith(Object.fromEntries(Object.entries(PARTS).flatMap(([part, names]) => names.map((name) => [`parts/${part}/${name}`, `made-up ${name}`])))), env = Object.fromEntries(Object.entries(PARTS).map(([part, names]) => [part.toUpperCase(), jsonSums(join(dir, 'parts', part), names)]))
  return { dir, env, parts: join(dir, 'parts'), into: join(dir, 'files') }
}
test('a release is put together from what each job built, and nothing else', () => {
  const { env, parts, into } = handed(), sums = collect(parts, into, VERSIONS, env)
  expect(readdirSync(into).sort()).toEqual(['SHA256SUMS', ...NAMES].sort()); expect(sums).toEqual(sumsOf(into, [...NAMES, 'SHA256SUMS'])); expect(checkSums(into, NAMES)).toBeUndefined()
})
test.each<[string, (h: ReturnType<typeof handed>) => void, string]>([
  ['a changed file', ({ parts }) => writeFileSync(join(parts, 'mac', NAMES[1]!), 'changed'), `${NAMES[1]} is not the file that was built.`],
  ['a file too much', ({ parts }) => writeFileSync(join(parts, 'windows', 'more.exe'), 'x'), 'more.exe does not belong here.'],
  ['a file of another job', ({ parts }) => writeFileSync(join(parts, 'packages', NAMES[1]!), 'x'), `${NAMES[1]} does not belong here.`],
  ['a missing file', ({ parts }) => rmSync(join(parts, 'linux', NAMES[0]!)), `${NAMES[0]} is missing.`],
  ['a missing part', ({ parts }) => rmSync(join(parts, 'linux'), { recursive: true }), `${NAMES[0]} is missing.`],
  ['a folder too much', ({ parts }) => mkdirSync(join(parts, 'app')), 'app does not belong here.'],
  ['a job without sums', ({ env }) => { env.MAC = '' }, 'There are no sums of the files.'],
  ['a job with half of its sums', ({ parts, env }) => { env.MAC = jsonSums(join(parts, 'mac'), [NAMES[1]!]) }, `There is no sum for ${NAMES[2]}.`],
  ['a job with a sum too much', ({ parts, env }) => { env.WINDOWS = JSON.stringify({ ...sumsOf(join(parts, 'windows'), PARTS.windows), [NAMES[1]!]: 'a'.repeat(64) }) }, `There is a sum for ${NAMES[1]}, which does not belong here.`],
  ['a sum that is none', ({ env }) => { env.WINDOWS = JSON.stringify({ [NAMES[3]!]: 'made-up' }) }, 'There are no sums of the files.'],
])('%s stops the release', (_, change, sentence) => { const h = handed(); change(h); expect(() => collect(h.parts, h.into, VERSIONS, h.env)).toThrow(sentence); expect(existsSync(h.into)).toBe(false) })
test('one file is compared with the sum of the job that built it', () => {
  const dir = all(), file = join(dir, NAMES[0]!), sums = jsonSums(dir, NAMES); expect(checkAgainst(file, sums)).toBeUndefined(); expect(checkAgainst(file, undefined)).toBeUndefined()
  for (const none of ['', '{}', '[]', 'null', '{"__proto__":"x"}', 'made-up']) expect(() => checkAgainst(file, none), none).toThrow()
  writeFileSync(file, 'changed'); expect(() => checkAgainst(file, sums)).toThrow(`${NAMES[0]} is not the file that was built.`)
})

const DIST = { 'main.js': 'start()', 'main.js.map': '{}', 'ui/index.html': '<p>é</p>', 'addon/.claude-plugin/plugin.json': '{}' }
test('the built app is handed on in one file, whole and without the maps, and comes out as it was', () => {
  const dir = folderWith(Object.fromEntries(Object.entries(DIST).map(([path, text]) => [`dist/${path}`, text]))), file = join(dir, 'app.json'), into = join(dir, 'other', 'dist'), sum = giveApp(join(dir, 'dist'), file); expect(sum).toBe(createHash('sha256').update(readFileSync(file)).digest('hex'))
  takeApp(file, into, sum); expect(readdirSync(into, { recursive: true, encoding: 'utf8' }).filter((f) => /\.\w+$/.test(f) && !f.endsWith('claude-plugin')).map((f) => f.replaceAll('\\', '/')).sort()).toEqual(['addon/.claude-plugin/plugin.json', 'main.js', 'ui/index.html'])
  for (const path of ['main.js', 'ui/index.html']) expect(readFileSync(join(into, path), 'utf8')).toBe(DIST[path as keyof typeof DIST]); expectMode(join(into, 'main.js'), 0o644)
  expect(() => takeApp(file, into, sum)).toThrow('There is a built app already.')
})
test('another built app than the one of the job is not even unpacked', () => {
  const dir = folderWith({ 'dist/main.js': 'start()' }), file = join(dir, 'app.json'), sum = giveApp(join(dir, 'dist'), file)
  for (const wrong of ['', undefined, 'a'.repeat(64)]) expect(() => takeApp(file, join(dir, 'x'), wrong)).toThrow('app.json is not the file that was built.')
  writeFileSync(file, readFileSync(file, 'utf8').replace('main.js', 'more.js')); expect(() => takeApp(file, join(dir, 'x'), sum)).toThrow('is not the file that was built'); expect(existsSync(join(dir, 'x'))).toBe(false)
  for (const path of ['../x', '/x', 'a/../../x', 'C:\\x', 'a\\..\\x', '']) { writeFileSync(file, JSON.stringify([[path, '']])); expect(() => takeApp(file, join(dir, 'x'), createHash('sha256').update(readFileSync(file)).digest('hex')), path).toThrow('a path that leads out'); expect(existsSync(join(dir, 'x'))).toBe(false) }
  expect(() => giveApp(join(dir, 'nowhere'), file)).toThrow()
})
test('a built app is there whole or not at all', () => {
  const dir = folderWith({}), file = join(dir, 'app.json'), into = join(dir, 'x', 'dist')
  for (const clash of [[['a.js', ''], ['b.js', ''], ['b.js', '']], [['a.js', ''], ['a.js/b', '']]]) {
    writeFileSync(file, JSON.stringify(clash)); expect(() => takeApp(file, into, createHash('sha256').update(readFileSync(file)).digest('hex'))).toThrow(); expect(readdirSync(join(dir, 'x'))).toEqual([])
  }
  writeFileSync(file, JSON.stringify([['a.js', '']])); takeApp(file, into, createHash('sha256').update(readFileSync(file)).digest('hex')); expect(readdirSync(join(dir, 'x'))).toEqual(['dist']); expectMode(into, 0o755)
})
test('a link in the built app is not left out in silence', () => {
  const dir = folderWith({ 'dist/main.js': 'start()', 'other/x.js': '' }); symlinkSync(join(dir, 'other'), join(dir, 'dist', 'ui'), 'junction')
  expect(() => giveApp(join(dir, 'dist'), join(dir, 'app.json'))).toThrow('ui is no ordinary file.'); expect(existsSync(join(dir, 'app.json'))).toBe(false)
})

test('Electron comes from its own releases, and only with the sum that the lock file vouches for', async () => {
  const bytes = Buffer.from('made-up zip'), name = 'electron-v9.9.9-darwin-x64.zip', sum = createHash('sha256').update(bytes).digest('hex'), dir = folderWith({ 'package.json': { version: '9.9.9' }, 'checksums.json': { [name]: sum } }), asked: string[] = []
  const from = (answer: Buffer, ok = true) => async (address: string) => { asked.push(address); return { ok, status: ok ? 200 : 500, arrayBuffer: async () => new Uint8Array(answer).buffer } }
  expect(await electronFor('x64', { folder: dir, fetching: from(bytes) })).toEqual(bytes); expect(asked).toEqual([`https://github.com/electron/electron/releases/download/v9.9.9/${name}`])
  await expect(electronFor('x64', { folder: dir, fetching: from(Buffer.from('other')) })).rejects.toThrow(`${name} is not the one that Electron's package names.`); await expect(electronFor('x64', { folder: dir, fetching: from(bytes, false) })).rejects.toThrow('500'); await expect(electronFor('arm64', { folder: dir, fetching: from(bytes) })).rejects.toThrow('names no sum')
})

const tree = (files: Record<string, string>) => ({ truncated: false, tree: [{ path: 'plugin', type: 'tree', sha: 'x' }, { path: 'README.md', type: 'blob', sha: 'y' }, ...Object.entries(files).map(([path, text]) => ({ path: `plugin/${path}`, type: 'blob', sha: blobId(Buffer.from(text)) }))] })
const addon = (version: string, hook = 'old') => ({ '.claude-plugin/plugin.json': JSON.stringify({ version }), 'hooks/a.json': hook })
const release = (tag_name: string, published_at: string, more: object = {}) => ({ tag_name, published_at, draft: false, assets: [], ...more })
const RELEASES = `/repos/${REPOSITORY}/releases?per_page=100`, MAIN = `/repos/${REPOSITORY}/git/ref/heads/main`, SHA = 'b'.repeat(40)
/** A project on GitHub whose last release has this add-on. */
const released = (files: Record<string, string>, releases = [release('v1.0.0-beta.1', '2027-01-02')]) => {
  const content = files['.claude-plugin/plugin.json']!
  return github({ [RELEASES]: releases, [`/repos/${REPOSITORY}/git/trees/v1.0.0-beta.1?recursive=1`]: tree(files), [`/repos/${REPOSITORY}/git/blobs/${blobId(Buffer.from(content))}`]: { encoding: 'base64', content: Buffer.from(content).toString('base64') } })
}
const compare = (files: Record<string, string>, { ask }: { ask: (path: string) => Promise<unknown> }, tag = 'v1.0.0-beta.2', extension = '0.9.1', isPublic = false) => addonProblems({ isPublic, built: new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)])), folder: 'plugin', extension, repository: REPOSITORY, tag, ask })
/** The same for the add-on on `main`, from which people get it. */
const onMain = (files: Record<string, string>) => { const content = Buffer.from(files['.claude-plugin/plugin.json']!); return github({ [RELEASES]: [], [MAIN]: { object: { sha: SHA } }, [`/repos/${REPOSITORY}/git/trees/${SHA}?recursive=1`]: tree(files), [`/repos/${REPOSITORY}/git/blobs/${blobId(content)}`]: { encoding: 'base64', content: content.toString('base64') } }) }
test('a file gets the number that git gives it', () => { expect(blobId(Buffer.from('hello\n'))).toBe(['ce013625030ba8db', 'a906f756967f9e9c', 'a394464a'].join('')) })
test('without an earlier release there is nothing to compare the add-on with', async () => {
  expect(await compare(addon('1.0.0'), github({ [RELEASES]: [] }))).toEqual([])
  expect(await compare(addon('1.0.0'), github({ [RELEASES]: [release('v9.9.9', '', { draft: true }), release('v1.0.0-beta.2', '2027-01-01')] }))).toEqual([])
})
const REFUSED = (where: string, version: string, now: string, files: string) => `The add-on is not the one of ${where}, so its version has to be higher than ${version}, or Claude Code would never fetch it. It is ${now}: ${files}.`
test('another add-on needs a higher number than the one of the last release, because Claude Code would never fetch it', async () => {
  const old = released(addon('1.0.0-beta.1'))
  expect(await compare(addon('1.0.0-beta.1', 'new'), old)).toEqual([REFUSED('v1.0.0-beta.1', '1.0.0-beta.1', '1.0.0-beta.1', 'hooks/a.json')])
  expect(await compare(addon('1.0.0-alpha.9'), old)).toEqual([REFUSED('v1.0.0-beta.1', '1.0.0-beta.1', '1.0.0-alpha.9', '.claude-plugin/plugin.json')])
  expect(await compare({ ...addon('1.0.0-beta.1'), 'more.mjs': '' }, old)).toEqual([expect.stringContaining('more.mjs')])
  const { 'hooks/a.json': _, ...less } = addon('1.0.0-beta.1'); expect(await compare(less, old)).toEqual([expect.stringContaining('hooks/a.json')])
})
test('the same add-on, and another one with a higher number, are fine', async () => {
  expect(await compare(addon('1.0.0-beta.1'), released(addon('1.0.0-beta.1')))).toEqual([]); expect(await compare(addon('1.0.0-beta.2', 'new'), released(addon('1.0.0-beta.1')))).toEqual([])
})
test('what is on main counts too, because people get the add-on from there before any release', async () => {
  expect(await compare(addon('1.0.0-beta.2'), onMain(addon('1.0.0-beta.2')))).toEqual([]); expect(await compare(addon('1.0.0-beta.2', 'new'), onMain(addon('1.0.0-beta.1')))).toEqual([])
  expect(await compare(addon('1.0.0-beta.2', 'new'), onMain(addon('1.0.0-beta.2')))).toEqual([REFUSED('main', '1.0.0-beta.2', '1.0.0-beta.2', 'hooks/a.json')])
  expect(await compare(addon('1.0.0-beta.2', 'new'), onMain(addon('1.0.0')))).toEqual([REFUSED('main', '1.0.0', '1.0.0-beta.2', '.claude-plugin/plugin.json, hooks/a.json')])
})
test('in the public project there has to be a main to compare with', async () => {
  const { ask } = released(addon('1.0.0-beta.1')); expect(await compare(addon('1.0.0-beta.2'), { ask }, undefined, undefined, true)).toEqual(['There is no branch main, so nobody can say which add-on people have.']); expect(await compare(addon('1.0.0-beta.2'), { ask })).toEqual([])
  expect(await compare(addon('1.0.0-beta.2'), onMain(addon('1.0.0-beta.2')), undefined, undefined, true)).toEqual([])
})
test('the last release counts, whatever order GitHub gives', async () => {
  const { ask, asked } = released(addon('1.0.0-beta.1'), [release('v0.9.0', '2026-12-30'), release('v1.0.0-beta.1', '2027-01-02'), release('v0.9.5', '2027-01-01')])
  await compare(addon('1.0.0-beta.2'), { ask }); expect(asked.find((path) => path.includes('/trees/'))).toContain('/trees/v1.0.0-beta.1?')
})
test('a release has a higher number than all that are out, and so has its extension', async () => {
  const old = released(addon('1.0.0-beta.1'), [release('v1.0.0-beta.1', '2027-01-02', { assets: [{ name: 'subherd-0.9.1.vsix' }] }), release('v0.9.0', '2026-12-30', { assets: [{ name: 'subherd-0.10.0.vsix' }] }), release('something else', '2026-12-01'), release('v9.0.0', '', { draft: true })])
  expect(await compare(addon('1.0.0-beta.2'), old, 'v1.0.0-beta.2', '0.10.1')).toEqual([]); expect(await compare(addon('1.0.0-beta.2'), old, 'v0.9.9', '0.10.1')).toEqual(['0.9.9 is not higher than 1.0.0-beta.1, which is out.'])
  for (const extension of ['0.9.1', '0.9.9', '0.10.0']) expect(await compare(addon('1.0.0-beta.2'), old, 'v1.0.0-beta.2', extension)).toEqual([`The extension ${extension} is not higher than 0.10.0, which is out. No store takes a number twice.`])
})
test('a trial is no release, so its number may be lower, and nobody counts it', async () => {
  expect(await compare(addon('0.0.0-try'), released(addon('1.0.0-beta.1')), 'v0.0.0-try', '0.0.0')).toEqual([])
  expect(await compare(addon('1.0.0-beta.1'), github({ [RELEASES]: [release('v0.0.0-try', '2027-01-02', { assets: [{ name: 'subherd-9.0.0.vsix' }] })] }))).toEqual([])
})
test('an answer that is not whole proves nothing', async () => {
  await expect(compare(addon('1.0.0'), github({}))).rejects.toThrow('GitHub does not list the releases.')
  await expect(compare(addon('1.0.0'), github({ [RELEASES]: [release('v1.0.0-beta.1', '2027-01-02')] }))).rejects.toThrow('GitHub does not list the files of v1.0.0-beta.1.')
  await expect(compare(addon('1.0.0'), github({ [RELEASES]: [release('v1.0.0-beta.1', '2027-01-02')], [`/repos/${REPOSITORY}/git/trees/v1.0.0-beta.1?recursive=1`]: { truncated: true, tree: [] } }))).rejects.toThrow('does not list the files')
  await expect(compare(addon('1.0.0'), github({ [RELEASES]: [], [MAIN]: { object: { sha: SHA } } }))).rejects.toThrow('GitHub does not list the files of main.')
})

const NEXT = `/repos/${REPOSITORY}/git/ref/heads/next`, TAGGED = 'c'.repeat(40), between = (base: string, head: string) => `/repos/${REPOSITORY}/compare/${base}...${head}`
/** Branches at these commits, with what GitHub says about the way from one to the other. */
const lineage = (toTag: string | undefined, toNext: string | undefined, more: object = {}) => branchProblems({ repository: REPOSITORY, commit: TAGGED, tag: 'v1.0.0', ...github({ [MAIN]: { object: { sha: SHA } }, [NEXT]: { object: { sha: 'd'.repeat(40) } }, [between(SHA, TAGGED)]: { status: toTag }, [between(TAGGED, 'd'.repeat(40))]: { status: toNext }, ...more }) })
test('a release is made from next, and main can be moved forward to it', async () => { for (const a of ['ahead', 'identical']) for (const b of ['ahead', 'identical']) expect(await lineage(a, b)).toEqual([]) })
test('a trial is not made in the public project', async () => { expect(await branchProblems({ repository: REPOSITORY, commit: TAGGED, tag: 'v0.0.0-try', ...github({}) })).toEqual(['A trial is only for a private copy of the project.']) })
test('a tag beside the branches is refused, whoever made it', async () => {
  for (const wrong of ['diverged', 'behind', undefined]) {
    expect(await lineage(wrong, 'ahead')).toEqual(['main holds something that this tag does not have, so it could not be moved forward to it.']); expect(await lineage('ahead', wrong)).toEqual(['The tagged commit is not on next.'])
  }
  expect(await lineage('ahead', 'ahead', { [NEXT]: undefined })).toEqual(['There is no branch next.']); for (const none of [undefined, {}]) expect(await lineage('ahead', 'ahead', { [MAIN]: none })).toEqual(['There is no branch main.'])
})

const REVIEWED = { can_admins_bypass: false, protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'User' }] }, { type: 'branch_policy' }], deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } }, TAGS = { branch_policies: [{ name: 'v*', type: 'tag' }] }
const environment = (found: unknown, policies: unknown = TAGS) => environmentProblems(['npm'], { repository: REPOSITORY, ...github({ [`/repos/${REPOSITORY}/environments/npm`]: found, [`/repos/${REPOSITORY}/environments/npm/deployment-branch-policies`]: policies }) })
test('a protected environment asks somebody and takes only tags', async () => { expect(await environment(REVIEWED)).toEqual([]) })
test('an environment that is missing or asks nobody is refused: GitHub would make one without protection', async () => {
  expect(await environment(undefined)).toEqual(['The environment npm does not exist.'])
  for (const protection_rules of [[], [{ type: 'wait_timer' }], [{ type: 'required_reviewers', reviewers: [] }], undefined]) expect(await environment({ ...REVIEWED, protection_rules })).toEqual(['The environment npm asks nobody before it starts.'])
  for (const can_admins_bypass of [true, undefined]) expect(await environment({ ...REVIEWED, can_admins_bypass })).toEqual(['In the environment npm administrators can go around the click.'])
  for (const deployment_branch_policy of [null, { protected_branches: true, custom_branch_policies: false }]) expect(await environment({ ...REVIEWED, deployment_branch_policy })).toEqual(['The environment npm is open to more than tags that begin with v.'])
  for (const policies of [null, { branch_policies: [] }, { branch_policies: [{ name: 'v*', type: 'branch' }] }, { branch_policies: [{ name: '*', type: 'tag' }] }]) expect(await environment(REVIEWED, policies)).toEqual(['The environment npm is open to more than tags that begin with v.'])
})

test('GitHub is asked with its key, and only "not there" is an answer among the errors', async () => {
  const seen: unknown[] = [], fetching = (status: number) => async (address: string, how: object) => { seen.push([address, how]); return { status, ok: status === 200, json: async () => ({ a: 1 }) } }
  expect(await asker('made-up', fetching(200))('/x')).toEqual({ a: 1 }); expect(seen).toEqual([['https://api.github.com/x', { headers: expect.objectContaining({ authorization: 'Bearer made-up' }), redirect: 'error' }]])
  expect(await asker('made-up', fetching(404))('/x')).toBeUndefined(); await expect(asker('made-up', fetching(403))('/x')).rejects.toThrow('GitHub answered 403 to /x.')
  expect(() => asker('')).toThrow('GH_TOKEN is missing.')
})

const CHANGES = '# Changelog\n\n## [1.0.0-beta.1] - 2027-01-02\n\nThe first one.\n\n### Added\n\n- All of it\n\n## 0.9.0\n\nOlder.\n'
test('the notes say what changed, how the apps are signed and how to check a file', () => {
  const unsigned = notesFor({ ...VERSIONS, isSigned: false, changes: CHANGES, npmTag: 'latest' }), signed = notesFor({ ...VERSIONS, isSigned: true, changes: CHANGES, npmTag: 'latest' })
  expect(unsigned).toContain('The first one.\n\n### Added\n\n- All of it'); expect(unsigned).not.toContain('Older.')
  expect(unsigned).toContain('The Mac app is **not signed** in this version'); expect(signed).toContain('The Mac app is signed, and Apple has checked it.'); expect(signed).not.toContain('not signed** in')
  for (const text of [signed, unsigned]) { for (const part of ['The Windows installer is not signed', 'SHA256SUMS', `gh attestation verify <file> --repo ${REPOSITORY} --source-ref refs/tags/v${VERSIONS.version}\n`, ...NAMES]) expect(text).toContain(part) }
})
test('the notes say how to get this very version from npm', () => {
  const by = (npmTag: string) => notesFor({ ...VERSIONS, isSigned: true, changes: CHANGES, npmTag }); expect(by('latest')).toContain('`npm install -g subherd`'); expect(by('beta')).toContain('`npm install -g subherd@beta`')
})
test('notes without an entry in the changelog say so, and those of a trial too', () => {
  for (const changes of [undefined, '', CHANGES]) expect(notesFor({ ...VERSIONS, version: '1.0.0', isSigned: true, changes, npmTag: 'latest' })).toContain('CHANGELOG.md has no entry for 1.0.0. Write one here before you publish.')
  expect(notesFor({ ...VERSIONS, version: '0.0.0-try', isSigned: false, changes: CHANGES, npmTag: 'latest' })).toMatch(/^\*\*A trial\. Do not publish it\.\*\*/); expect(notesFor({ ...VERSIONS, isSigned: true, changes: CHANGES, npmTag: 'latest' })).not.toContain('trial')
})

/** Notes every program that would be started. */
const runner = (work: (args: string[]) => void = () => {}) => { const ran: [string, string[]][] = []; return { ran, run: (program: string, args: string[]) => { ran.push([program, args]); work(args) } } }
const TAG = 'v1.0.0-beta.1', ALL = [...NAMES, 'SHA256SUMS'], TAG_REF = `/repos/${REPOSITORY}/git/ref/tags/${TAG}`
/** A GitHub on which `gh` makes a draft with the files of a folder, changed by `spoil`, or stops after some of them. */
function drafting({ releases = [] as object[], sha = SHA, answers = {}, spoil = (assets: object[]) => assets, fails = false, change = (_: string) => {}, sums, isSigned = true, version = VERSIONS.version }: { releases?: object[]; sha?: string; answers?: object; spoil?: (assets: { name: string; digest: string | null; state: string }[]) => object[]; fails?: boolean; change?: (folder: string) => void; sums?: string; isSigned?: boolean; version?: string } = {}) {
  const folder = all(); writeSums(folder, NAMES); const given = sums ?? jsonSums(folder, ALL); change(folder); const there = [...releases]
  const { ran, run } = runner((args) => {
    if (args[1] !== 'create') return
    there.push({ id: 7, tag_name: TAG, draft: true, assets: spoil(ALL.map((name) => ({ name, state: 'uploaded', digest: `sha256:${sumsOf(folder, ALL)[name]}` }))) }); if (fails) throw new Error('gh ended with 1')
  })
  const ask = async (path: string) => ({ [RELEASES]: there, [TAG_REF]: { object: { type: 'commit', sha } }, ...answers } as Record<string, unknown>)[path]
  return { ran, folder, done: makeDraft({ ...VERSIONS, version, isSigned, tag: TAG, commit: SHA, folder, sums: given, notesFor: (npmTag: string) => `notes for ${npmTag}`, run, ask, pause: async () => {} }) }
}
const REMOVED = ['gh', ['api', '--method', 'DELETE', `repos/${REPOSITORY}/releases/7`]]
test('what is made is always a draft, with every file and its sums', async () => {
  const { ran, folder, done } = drafting(); await done
  expect(ran).toEqual([['gh', ['release', 'create', TAG, '--repo', REPOSITORY, '--draft', '--verify-tag', '--title', 'Subherd 1.0.0-beta.1', '--notes', 'notes for latest', '--prerelease', ...ALL.map((name) => join(folder, name))]]])
})
test('there is no draft with a Mac app that is not signed, unless it is a trial', async () => {
  const { ran, done } = drafting({ isSigned: false }); await expect(done).rejects.toThrow('The Mac app is not signed and checked by Apple. Only a trial may go without that.'); expect(ran).toEqual([])
  // A trial gets further, and stops at its files, which are not of this version.
  await expect(drafting({ isSigned: false, version: '0.0.0-try' }).done).rejects.toThrow('does not belong here')
})
test('the tag has to be at the commit that was built, also when it is one with a text', async () => {
  const away = drafting({ sha: 'e'.repeat(40) }); await expect(away.done).rejects.toThrow(`${TAG} is at another commit now.`); expect(away.ran).toEqual([])
  const gone = drafting({ answers: { [TAG_REF]: undefined } }); await expect(gone.done).rejects.toThrow('another commit'); expect(gone.ran).toEqual([])
  const object = { object: { type: 'tag', sha: 'f'.repeat(40) } }, withText = (sha: string) => ({ [TAG_REF]: object, [`/repos/${REPOSITORY}/git/tags/${'f'.repeat(40)}`]: { object: { type: 'commit', sha } } })
  await drafting({ answers: withText(SHA) }).done; await expect(drafting({ answers: withText('e'.repeat(40)) }).done).rejects.toThrow('another commit')
})
test.each<[string, Parameters<typeof drafting>[0], string]>([
  ['a changed file', { change: (folder) => writeFileSync(join(folder, NAMES[0]!), 'changed') }, 'is not the file that was built'],
  ['a file too much', { change: (folder) => writeFileSync(join(folder, 'more.txt'), 'x') }, 'more.txt does not belong here.'],
  ['a missing file', { change: (folder) => rmSync(join(folder, NAMES[5]!)) }, `${NAMES[5]} is missing.`],
  ['a changed list with the file that fits it', { change: (folder) => { writeFileSync(join(folder, NAMES[0]!), 'changed'); rmSync(join(folder, 'SHA256SUMS')); writeSums(folder, NAMES) } }, 'is not the file that was built'],
  ['no sums', { sums: '' }, 'There are no sums of the files.'],
])('%s makes no draft', async (_, how, sentence) => { const { ran, done } = drafting(how); await expect(done).rejects.toThrow(sentence); expect(ran).toEqual([]) })
test.each<[string, Parameters<typeof drafting>[0]]>([
  ['with a file less', { spoil: (assets) => assets.slice(1) }], ['with a file more', { spoil: (assets) => [...assets, { name: 'more', state: 'uploaded', digest: 'sha256:x' }] }], ['with another file', { spoil: ([one, ...rest]) => [{ ...one, digest: 'sha256:x' }, ...rest] }],
  ['with a file that is not all there', { spoil: ([one, ...rest]) => [{ ...one, state: 'open' }, ...rest] }], ['with a file without a sum', { spoil: ([one, ...rest]) => [{ ...one, digest: null }, ...rest] }], ['whose upload stopped', { fails: true }],
])('a draft %s is removed again, and the job fails', async (_, how) => { const { ran, done } = drafting(how); await expect(done).rejects.toThrow(/The draft was not whole, so it was removed\./); expect(ran.at(-1)).toEqual(REMOVED) })
test('a draft that does not show up is an error, and nothing else is touched', async () => {
  const other = { id: 9, tag_name: 'v9.9.9', draft: true, assets: [] }, { ran, done } = drafting({ releases: [other], answers: { [RELEASES]: [other] } }); await expect(done).rejects.toThrow('GitHub does not show the draft.'); expect(ran).toHaveLength(1)
})
test('no script knows a way to publish a release', () => {
  for (const name of ['draft', 'published', 'files', 'tag', 'notes', 'mac', 'addon', 'environments', 'github', 'project', 'app', 'branches', 'electron', 'sums', 'addresses', 'placeholder']) { const text = readFileSync(join(import.meta.dirname, `../../../scripts/release/${name}.mjs`), 'utf8'); expect(text, name).not.toMatch(/draft\s*[=:]\s*['"]?false|'edit'|method:|PATCH|POST/); expect(text.match(/'--method'[^\]]*/g) ?? []).toEqual(name === 'draft' ? ["'--method', 'DELETE', `repos/${repository}/releases/${made.id}`"] : []); expect(text.match(/'release', 'create'/g) ?? []).toHaveLength(name === 'draft' ? 1 : 0) }
})
test('a second draft, or one for a release that is out, is refused', async () => {
  for (const [draft, sentence] of [[true, `There is a draft for ${TAG} already. Delete it first.`], [false, `${TAG} is published already.`]] as const) { const { ran, done } = drafting({ releases: [release(TAG, '', { draft })] }); await expect(done).rejects.toThrow(sentence); expect(ran).toEqual([]) }
})

const PUBLISHED = { tag_name: 'v1.0.0-beta.1', draft: false, published_at: '2027-01-02', assets: [...NAMES, 'SHA256SUMS'].map((name) => ({ name })) }
const ENV = { GITHUB_REF: 'refs/tags/v1.0.0-beta.1', GITHUB_REF_NAME: 'v1.0.0-beta.1', GITHUB_REPOSITORY: REPOSITORY, GITHUB_SHA: 'a'.repeat(40) }
const state = (found: unknown = PUBLISHED, env: object = {}, root = project()) => releaseProblems({ root, env: { ...ENV, ...env }, ...github({ [`/repos/${REPOSITORY}/releases/tags/v1.0.0-beta.1`]: found, [`/repos/${REPOSITORY}/releases/tags/v0.0.0-try`]: { ...PUBLISHED, tag_name: 'v0.0.0-try' } }) })
test('a release that is out, whole and of this version may go to the stores', async () => { expect(await state()).toEqual([]) })
test('a draft, a trial, another project and another set of files go nowhere', async () => {
  expect(await state(null)).toEqual(['There is no published release for v1.0.0-beta.1.'])
  for (const wrong of [{ draft: true }, { published_at: null }, { tag_name: 'v2.0.0' }]) expect(await state({ ...PUBLISHED, ...wrong })).toEqual(['There is no published release for v1.0.0-beta.1.'])
  expect(await state({ ...PUBLISHED, assets: PUBLISHED.assets.slice(1) })).toEqual([`The release has not exactly the files that belong to it: ${NAMES[0]}.`])
  expect(await state({ ...PUBLISHED, assets: [...PUBLISHED.assets, { name: 'more.exe' }] })).toEqual(['The release has not exactly the files that belong to it: more.exe.'])
  expect(await state(PUBLISHED, { GITHUB_REPOSITORY: 'somebody/copy' })).toEqual(['Only somebody/subherd goes to the stores.'])
  expect(await state(PUBLISHED, { GITHUB_REF: 'refs/heads/v1.0.0-beta.1' })).toEqual(['This was not started by a tag.'])
  expect(await state(PUBLISHED, { GITHUB_REF: 'refs/tags/v0.0.0-try', GITHUB_REF_NAME: 'v0.0.0-try' }, project('0.0.0-try'))).toEqual(expect.arrayContaining(['A trial goes to no store.']))
  expect(await state(PUBLISHED, {}, project('1.0.0'))).toEqual(expect.arrayContaining([expect.stringContaining('has the version 1.0.0.')]))
})
test('whoever names no tag on npm gets the newest version, and an early one only until there is a finished one', () => {
  for (const out of [[], ['v1.0.0-beta.1'], ['v0.0.0-try', 'something else']]) expect([tagFor('1.0.0-beta.2', out), tagFor('1.0.0', out)]).toEqual(['latest', 'latest'])
  expect(tagFor('1.1.0-beta.1', ['v1.0.0-beta.1', 'v1.0.0'])).toBe('beta'); expect(tagFor('1.0.1', ['v1.0.0'])).toBe('latest')
})
test('an early version never goes before a higher one', () => {
  expect(tagFor('1.0.0-beta.1', ['v1.0.0-beta.1', 'v1.0.0-beta.2'])).toBe('older'); expect(tagFor('1.1.0-beta.1', ['v1.0.0', 'v1.1.0-beta.2'])).toBe('older'); expect(tagFor('1.0.0-beta.3', ['v1.0.0'])).toBe('older'); expect(tagFor('1.1.0-beta.2', ['v1.0.0', 'v1.1.0-beta.1'])).toBe('beta')
})
test('a repair of an older line never becomes what everybody gets', () => { expect(tagFor('1.0.1', ['v1.0.0', 'v1.1.0'])).toBe('older'); expect(tagFor('1.0.1', ['v1.0.0', 'v1.1.0-beta.1'])).toBe('latest') })

/** The release is out, and `main` is so far from the tag. */
const out = (status: string | undefined = 'identical', more: object = {}) => ({ [`/repos/${REPOSITORY}/releases/tags/v1.0.0-beta.1`]: PUBLISHED, [MAIN]: { object: { sha: SHA } }, [between(ENV.GITHUB_SHA, SHA)]: { status }, ...more })
test('no store gets anything before main has moved to the tag, and a later main is fine', async () => {
  const get = (answers: object) => { const { ran, run } = runner(); return { ran, done: fetchFile('npm', { root: project(), folder: join(folderWith({}), 'files'), env: ENV, run, ...github(answers as Record<string, unknown>) }) } }
  for (const answers of [out('behind'), out('diverged'), out(undefined, { [between(ENV.GITHUB_SHA, SHA)]: undefined }), out('ahead', { [MAIN]: undefined })]) { const { ran, done } = get(answers); await expect(done).rejects.toThrow('Move main to the tag first.'); expect(ran).toEqual([]) }
  for (const status of ['ahead', 'identical']) { const { ran, done } = get(out(status)); await expect(done).rejects.toThrow(/SHA256SUMS/); expect(ran).toHaveLength(1) }
})
test.each([['npm', 'subherd-1.0.0-beta.1.tgz'], ['vsix', 'subherd-0.9.0.vsix']])('for a store, the %s file is taken from the release, and its sum and its origin are checked', async (kind, name) => {
  const folder = join(folderWith({}), 'files'), source = all(); writeSums(source, NAMES)
  const { ran, run } = runner((args) => { if (args[0] === 'release') { mkdirSync(folder); for (const file of [name, 'SHA256SUMS']) writeFileSync(join(folder, file), readFileSync(join(source, file))) } })
  expect(await fetchFile(kind, { root: project(), folder, env: ENV, run, ...github(out()) })).toBe(join(folder, name))
  expect(ran).toEqual([
    ['gh', ['release', 'download', 'v1.0.0-beta.1', '--repo', REPOSITORY, '--dir', folder, '--pattern', name, '--pattern', 'SHA256SUMS']],
    ['gh', ['attestation', 'verify', join(folder, name), '--repo', REPOSITORY, '--signer-workflow', `${REPOSITORY}/.github/workflows/release.yml`, '--source-ref', 'refs/tags/v1.0.0-beta.1', '--source-digest', 'a'.repeat(40), '--deny-self-hosted-runners']],
  ])
})
test('a file that was exchanged in the release, or a release that was taken back since, goes to no store', async () => {
  const name = NAMES.at(-1)!, answers = out(), folder = join(folderWith({}), 'files'), source = all(); writeSums(source, NAMES)
  const { ran, run } = runner(() => { mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, name), 'changed'); writeFileSync(join(folder, 'SHA256SUMS'), readFileSync(join(source, 'SHA256SUMS'))) })
  await expect(fetchFile('npm', { root: project(), folder, env: ENV, run, ...github(answers) })).rejects.toThrow('is not the file that was built'); expect(ran).toHaveLength(1)
  const never = runner(); await expect(fetchFile('npm', { root: project(), folder: join(folder, 'x'), env: ENV, run: never.run, ...github({}) })).rejects.toThrow('There is no published release'); expect(never.ran).toEqual([]); expect(existsSync(join(folder, 'x'))).toBe(false)
  await expect(fetchFile('npm', { root: project(), folder, env: ENV, run: () => { throw new Error('gh ended with 1') }, ...github(answers) })).rejects.toThrow('gh ended with 1')
})

test('the package that keeps the name on npm holds a page and nothing else', () => {
  const folder = folderWith({}); placeholder(project(), join(folder, 'first')); expect(readdirSync(join(folder, 'first')).sort()).toEqual(['README.md', 'package.json'])
  const manifest = JSON.parse(readFileSync(join(folder, 'first/package.json'), 'utf8')), page = readFileSync(join(folder, 'first/README.md'), 'utf8')
  expect(manifest).toEqual({ name: 'subherd', version: '0.0.1', description: expect.stringContaining('A first page'), license: 'MIT', author: { name: 'Diego' }, repository: { type: 'git', url: 'git+https://github.com/somebody/subherd.git' } })
  expect(page).toContain('holds nothing but this page'); expect(page).toContain('https://github.com/somebody/subherd')
  // npm would add the number of the last commit of a repository around it.
  const inside = folderWith({ '.git/HEAD': '', 'a/b.txt': '' }); expect(() => placeholder(project(), join(inside, 'a/first'))).toThrow('The folder lies inside of a git repository. Choose another place, such as /tmp.'); expect(existsSync(join(inside, 'a/first'))).toBe(false)
  // Whatever stood there is not overwritten, and does not go out with it.
  expect(() => placeholder(project(), join(folder, 'first'))).toThrow('EEXIST')
})

const NO_REPLY = ['1234+somebody', 'users.noreply.github.com'].join('@'), GITHUB = ['noreply', 'github.com'].join('@'), OWN = ['some.body', 'example.com'].join('@')
/** A repository with a branch `main` as it is at `origin`, and what `next` has beyond it. */
function history(work: (git: (...args: string[]) => string, commit: (author: string, committer?: string) => string) => void): string {
  const dir = folderWith({}), git = (...args: string[]) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=none', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_CONFIG_GLOBAL: join(dir, 'none'), GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_COMMITTER_NAME: 'C', GIT_AUTHOR_EMAIL: NO_REPLY, GIT_COMMITTER_EMAIL: GITHUB, ...who } }).trim()
  let who = {}; const commit = (author: string, committer = author) => { who = { GIT_AUTHOR_EMAIL: author, GIT_COMMITTER_EMAIL: committer }; git('commit', '-q', '--allow-empty', '-m', 'x'); who = {}; return git('rev-parse', '--short=10', 'HEAD') }
  git('init', '-q', '-b', 'main'); commit(NO_REPLY); git('update-ref', 'refs/remotes/origin/main', 'HEAD'); git('switch', '-q', '-c', 'next'); work(git, commit); return dir
}
const push = (root: string, ref = 'refs/heads/next') => addressProblems({ root, env: { GITHUB_EVENT_NAME: 'push', GITHUB_REF: ref } })
test("a commit that shows its maker's own address stops the tests and the release, and the address is not repeated", () => {
  expect(push(history((_, commit) => { commit(NO_REPLY); commit(NO_REPLY, GITHUB); commit(['49699333+dependabot[bot]', 'users.noreply.github.com'].join('@'), GITHUB) }))).toEqual({ wrong: [], shown: [] })
  let id = ''; const slipped = history((_, commit) => { commit(NO_REPLY); id = commit(OWN); commit(NO_REPLY) })
  for (const ref of ['refs/heads/next', 'refs/tags/v1.0.0']) expect(push(slipped, ref)).toEqual({ wrong: [id], shown: [] })
  for (const address of [`x${NO_REPLY}.example.com`, ['a', 'noreply.github.com.example.com'].join('@'), ['a', 'noreplygithub.com'].join('@'), '']) expect(push(history((_, commit) => { commit(address || OWN) })).wrong, address).toHaveLength(1)
  // On main every commit counts, and elsewhere those that main does not have yet.
  const old = history((git) => { git('update-ref', 'refs/remotes/origin/main', 'HEAD') }); expect(push(old)).toEqual({ wrong: [], shown: [] })
  let first = ''; const main = history((git, commit) => { first = commit(OWN); git('update-ref', 'refs/remotes/origin/main', 'HEAD') }); expect(push(main).wrong).toEqual([]); expect(push(main, 'refs/heads/main').wrong).toEqual([first])
})
test('the address of somebody who helped is their own choice, so it is only said', () => {
  // As GitHub makes one commit of a pull request, and as it merges one with all of its commits.
  let id = ''; expect(push(history((_, commit) => { id = commit(OWN, GITHUB) }))).toEqual({ wrong: [], shown: [id] })
  const merged = history((git, commit) => { git('switch', '-q', '-c', 'help'); commit(OWN); git('switch', '-q', 'next'); commit(NO_REPLY); git('merge', '-q', '--no-ff', '-m', 'x', 'help') }); expect(push(merged)).toEqual({ wrong: [], shown: [] })
  // Whoever merges on GitHub's page is the author of that commit, and that is the owner.
  const own = history((git, commit) => { git('switch', '-q', '-c', 'help'); commit(NO_REPLY, GITHUB); git('switch', '-q', 'next'); commit(NO_REPLY); git('merge', '-q', '--no-ff', '-m', 'x', 'help'); git('commit', '-q', '--amend', '--no-edit', '--allow-empty', `--author=A <${OWN}>`) }); expect(push(own).wrong).toHaveLength(1)
})
/** What GitHub says about a pull request from this repository. */
const event = (from: string | null) => { const file = join(folderWith({}), 'event.json'); writeFileSync(file, JSON.stringify({ pull_request: { head: { repo: from && { full_name: from } } } })); return { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/1/merge', GITHUB_REPOSITORY: 'somebody/subherd', GITHUB_EVENT_PATH: file } }
test('in a pull request from the repository itself an address is an error, because only the maintainer can make one', () => {
  for (const [author, committer] of [[OWN, OWN], [OWN, GITHUB], [NO_REPLY, OWN]] as const) {
    let id = ''; const root = history((git, commit) => { git('switch', '-q', '-c', 'work'); id = commit(author, committer); commit(NO_REPLY); git('switch', '-q', 'next'); commit(NO_REPLY); git('merge', '-q', '--no-ff', '-m', 'x', 'work') })
    expect(addressProblems({ root, env: event('somebody/subherd') })).toEqual({ wrong: [id], shown: [] }); for (const from of ['helper/subherd', 'somebody/subherd-2', null]) expect(addressProblems({ root, env: event(from) }), String(from)).toEqual({ wrong: [], shown: [id] })
  }
  // What came to main from somebody else is out already, and goes back to next with such a pull request.
  const back = history((git, commit) => { git('switch', '-q', 'main'); commit(OWN); git('update-ref', 'refs/remotes/origin/main', 'HEAD'); git('switch', '-q', 'next'); commit(NO_REPLY); git('merge', '-q', '--no-ff', '-m', 'x', 'main') }); expect(addressProblems({ root: back, env: event('somebody/subherd') })).toEqual({ wrong: [], shown: [] })
})
test('run by hand before the opening, it looks at everything that was ever kept: every branch, every tag, and what was merged', () => {
  const ids: string[] = [], root = history((git, commit) => {
    git('switch', '-q', '-c', 'help'); ids.push(commit(OWN)); git('switch', '-q', 'next'); commit(NO_REPLY); git('merge', '-q', '--no-ff', '-m', 'x', 'help'); git('branch', '-q', '-D', 'help')
    git('switch', '-q', '-c', 'other', 'main'); ids.push(commit(OWN, GITHUB)); git('switch', '-q', '--detach', 'main'); ids.push(commit(NO_REPLY, OWN)); git('tag', 'v0'); git('switch', '-q', 'main'); git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  })
  const { wrong, shown } = addressProblems({ root, env: {} }); expect([wrong.toSorted(), shown]).toEqual([ids.toSorted(), []]); expect(addressProblems({ root: history((_, commit) => { commit(NO_REPLY) }), env: {} })).toEqual({ wrong: [], shown: [] })
})
test('in a pull request of a helper every address that would become public is said, and nothing fails', () => {
  let id = ''; const root = history((git, commit) => { git('switch', '-q', '-c', 'help'); id = commit(OWN); commit(NO_REPLY); git('switch', '-q', 'next'); commit(NO_REPLY); git('merge', '-q', '--no-ff', '-m', 'x', 'help') })
  expect(addressProblems({ root, env: event('helper/subherd') })).toEqual({ wrong: [], shown: [id] })
  const script = join(import.meta.dirname, '../../../scripts/release/addresses.mjs'), say = (env: object, cwd = root) => { const { status, stdout } = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8', env: { ...process.env, ...env } }); expect(stdout).not.toContain('example.com'); return [status, stdout] as const }
  const [ended, said] = say(event('helper/subherd')); expect(ended).toBe(0); expect(said).toMatch(new RegExp(`^::warning::.*${id}.*https://github\\.com/settings/emails`, 's'))
  const [failed, why] = say({ GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/next' }, history((_, commit) => { commit(OWN) })); expect(failed).toBe(1); expect(why).toMatch(/^::error::/)
})
test('a copy without its history is no reason to say that all is well', () => {
  const from = history((_, commit) => { commit(OWN); commit(NO_REPLY) }), dir = folderWith({}); execFileSync('git', ['clone', '-q', '--depth', '1', `file://${from}`, join(dir, 'copy')], { stdio: 'ignore' })
  expect(() => push(join(dir, 'copy'))).toThrow('The history is not here.')
})
