import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { filesOf } from '../../../scripts/project-files.mjs'
import { notReady } from '../../../scripts/release-check.mjs'

const script = join(import.meta.dirname, '../../../scripts/release-check.mjs')

const made: string[] = []
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })

/** The start of a picture: its size is all that counts here. */
function png(width: number, height = width): Buffer {
  const bytes = Buffer.alloc(33)
  bytes.write('\x89PNG\r\n\x1a\n', 'latin1'); bytes.writeUInt32BE(13, 8); bytes.write('IHDR', 12); bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20)
  return bytes
}
const ICNS = Buffer.from('icns\0\0\0\x10ic07\0\0\0\x08', 'latin1'), ICO = Buffer.from([0, 0, 1, 0, 1, 0, 16, 16])
const MIT = 'MIT License\n\nCopyright (c) 2026 Somebody\n\nPermission is hereby granted, free of charge, to any person'
const EXTENSION = { name: 'made-up', version: '0.9.0', publisher: 'somebody', license: 'MIT', icon: 'icon.png' }
const READY: Record<string, string | Buffer | object> = {
  LICENSE: MIT, 'THIRD-PARTY.md': 'Made by others.', 'CHANGELOG.md': 'What changed.', '.gitignore': 'dist\n',
  'packages/engine/package.json': { version: '1.0.0-beta.1' }, 'packages/addon/package.json': { version: '1.0.0-beta.1' }, 'packages/desktop/package.json': { version: '1.0.0-beta.1' }, 'packages/terminal/package.json': { version: '1.0.0-beta.1', license: 'MIT' },
  'packages/addon/.claude-plugin/plugin.json': { version: '1.0.0-beta.1', license: 'MIT' },
  'packages/vscode/package.json': EXTENSION, 'packages/vscode/icon.png': png(128),
  'packages/desktop/icons/icon.icns': ICNS, 'packages/desktop/icons/icon.ico': ICO, 'packages/desktop/icons/icon.png': png(1024),
  'packages/engine/src/brand.ts': "export const RELEASES: string = 'https://example.com/releases'\n",
  'scripts/installer/parts.json': { parts: [], unclear: [] },
}
/** A made-up project. `undefined` leaves a file out. */
function project(changes: Record<string, string | Buffer | object | undefined> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'release-')); made.push(dir)
  execFileSync('git', ['init', '-q'], { cwd: dir })
  for (const [path, content] of Object.entries({ ...READY, ...changes })) {
    if (content === undefined) continue
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content))
  }
  return dir
}

test('a project with everything in order is ready', () => { expect(notReady(project())).toEqual([]) })

test('build results are no files of the project, a new file is, and without git it is the same', () => {
  const dir = project({ 'packages/engine/dist/a.js': 'x', 'new.txt': 'x', '.gitignore': '# built\ndist\npackages/x/out/\n*.vsix\n', 'packages/x/out/b.js': 'x', 'packages/y/out/b.js': 'x', 'a.vsix': 'x' }), listed = filesOf(dir)
  for (const file of ['new.txt', '.gitignore', 'packages/y/out/b.js']) expect(listed).toContain(file)
  for (const file of ['packages/engine/dist/a.js', 'packages/x/out/b.js', 'a.vsix']) expect(listed).not.toContain(file)
  rmSync(join(dir, '.git'), { recursive: true, force: true, maxRetries: 5 }); expect(filesOf(dir)).toEqual(listed)
})
test('a file that git knows and that was deleted since is no trouble', () => {
  const dir = project({ 'gone.txt': 'x' }); execFileSync('git', ['add', '-A'], { cwd: dir, stdio: 'ignore' }); rmSync(join(dir, 'gone.txt')); expect(notReady(dir)).toEqual([]); expect(filesOf(dir)).not.toContain('gone.txt')
})

test('all versions are one number, except the one of the extension', () => {
  expect(notReady(project({ 'packages/engine/package.json': { version: '1.0.0' } }))).toEqual(['The versions differ: 1.0.0-beta.1 (packages/addon/.claude-plugin/plugin.json, packages/addon/package.json, packages/desktop/package.json, packages/terminal/package.json), 1.0.0 (packages/engine/package.json).'])
  expect(notReady(project({ 'packages/engine/package.json': {} }))).toEqual(['packages/engine/package.json has no version.'])
})
test('the version of the extension has no suffix, because the Marketplace takes none', () => {
  for (const version of ['0.9.0-beta.1', undefined]) expect(notReady(project({ 'packages/vscode/package.json': { ...EXTENSION, version } }))).toEqual(['packages/vscode/package.json needs a version of three numbers.'])
})
test('there is a licence, and all that gets published names the same one', () => {
  for (const LICENSE of [undefined, ' \n']) expect(notReady(project({ LICENSE }))).toEqual(['There is no LICENSE file with a text.', 'The npm package would have no LICENSE.', 'The extension would have no LICENSE.'])
  expect(notReady(project({ 'packages/terminal/package.json': { version: '1.0.0-beta.1' } }))).toEqual(['packages/terminal/package.json names no licence.'])
  expect(notReady(project({ 'packages/vscode/package.json': { ...EXTENSION, license: 'ISC' } }))).toEqual(['The licences differ: MIT (packages/addon/.claude-plugin/plugin.json, packages/terminal/package.json), ISC (packages/vscode/package.json).'])
})
test('the npm package and the extension get the files about rights and changes from the root of the project', () => {
  expect(notReady(project({ 'THIRD-PARTY.md': undefined }))).toEqual(['The npm package would have no THIRD-PARTY.md.', 'The extension would have no THIRD-PARTY.md.'])
  // The npm package has no list of changes.
  expect(notReady(project({ 'CHANGELOG.md': ' \n' }))).toEqual(['The extension would have no CHANGELOG.md.'])
  expect(notReady(project({ LICENSE: undefined, 'THIRD-PARTY.md': '' }))).toEqual(['There is no LICENSE file with a text.', 'The npm package would have no LICENSE.', 'The npm package would have no THIRD-PARTY.md.', 'The extension would have no LICENSE.', 'The extension would have no THIRD-PARTY.md.'])
})
test('the extension has a publisher', () => {
  for (const publisher of [undefined, '']) expect(notReady(project({ 'packages/vscode/package.json': { ...EXTENSION, publisher } }))).toEqual(['packages/vscode/package.json names no publisher.'])
})
test('the extension has an icon that the Marketplace takes', () => {
  const icon = (icon: string | undefined, file?: Buffer | string) => notReady(project({ 'packages/vscode/package.json': { ...EXTENSION, icon }, 'packages/vscode/icon.png': file }))
  expect(icon(undefined)).toEqual(['packages/vscode/package.json names no icon.'])
  for (const file of [undefined, '<svg/>', png(64), png(256, 128)]) expect(icon('icon.png', file)).toEqual(['packages/vscode/icon.png is not a square PNG of at least 128 pixels.'])
})
test('an icon that is empty or something else does not count', () => {
  for (const [type, right] of [['icns', ICNS], ['ico', ICO], ['png', png(1024)]] as const) for (const file of ['', 'x', Buffer.alloc(100), type === 'png' ? ICNS : png(1024), right.subarray(0, 4)]) {
    expect(notReady(project({ [`packages/desktop/icons/icon.${type}`]: file }))).toEqual([`packages/desktop/icons/icon.${type} is empty or no picture of its kind.`])
  }
  expect(notReady(project({ 'packages/vscode/icon.png': '' }))).toEqual(['packages/vscode/icon.png is not a square PNG of at least 128 pixels.'])
})
test('the desktop app has its icons', () => { expect(notReady(project({ 'packages/desktop/icons/icon.ico': undefined }))).toEqual(['packages/desktop/icons/icon.ico is missing.']) })
test('a manifest that is missing or damaged is named', () => {
  expect(notReady(project({ 'packages/vscode/package.json': '{' }))).toEqual(["packages/vscode/package.json is missing or can't be read."])
  expect(notReady(project({ 'packages/terminal/package.json': undefined }))).toEqual(["packages/terminal/package.json is missing or can't be read."])
})

test('a manifest that is no object is no manifest', () => {
  for (const file of ['packages/vscode/package.json', 'packages/terminal/package.json', 'packages/engine/package.json', 'packages/addon/.claude-plugin/plugin.json']) for (const text of ['null', '[]', '"x"', '1']) {
    expect(notReady(project({ [file]: text })), `${file} ${text}`).toEqual([`${file} is missing or can't be read.`])
  }
})
test('every workspace has a manifest', () => {
  expect(notReady(project({ 'packages/host/src/a.ts': 'x', 'packages/notes.txt': 'x' }))).toEqual(["packages/host/package.json is missing or can't be read."])
})
test('a version is one that npm takes', () => {
  for (const version of ['1.0', 'v1.0.0', '1.0.0 ', '01.0.0', '1.0.0-', 'latest', 1, {}]) expect(notReady(project({ 'packages/ui/package.json': { version } }))[0], JSON.stringify(version)).toBe('packages/ui/package.json has a version that is none.')
  for (const version of ['1.0', '1.0.0.0', '01.0.0', 1, null]) expect(notReady(project({ 'packages/vscode/package.json': { ...EXTENSION, version } })), JSON.stringify(version)).toEqual(['packages/vscode/package.json needs a version of three numbers.'])
})
test('the packages ask for each other in the version that they have', () => {
  const ui = { name: '@x/ui', version: '1.0.0-beta.1' }, asks = (manifest: object) => notReady(project({ 'packages/ui/package.json': ui, 'packages/host/package.json': { name: '@x/host', version: '1.0.0-beta.1', ...manifest } }))
  expect(asks({ dependencies: { '@x/ui': '1.0.0-beta.1', other: '^3.0.0' } })).toEqual([])
  for (const kind of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) for (const version of ['0.1.0', '^1.0.0-beta.1', '*']) expect(asks({ [kind]: { '@x/ui': version } })).toEqual([`packages/host/package.json asks for @x/ui ${version}, which is 1.0.0-beta.1.`])
})
test('the licence is the one that the manifests name', () => {
  for (const LICENSE of ['You may use it.', MIT.replace('Copyright (c) 2026 Somebody', ''), 'MIT License']) expect(notReady(project({ LICENSE }))).toEqual(['LICENSE is not the text of MIT with the year and the name of the author.'])
  expect(notReady(project({ 'packages/terminal/package.json': { version: '1.0.0-beta.1', license: ['MIT'] } }))).toEqual(['packages/terminal/package.json names no licence.'])
})
test('a publisher is one that the Marketplace takes', () => {
  for (const publisher of ['my name', '-x', 'x.y', 7]) expect(notReady(project({ 'packages/vscode/package.json': { ...EXTENSION, publisher } })), String(publisher)).toEqual(['packages/vscode/package.json names no publisher.'])
})

test('the command prints a line for each thing and ends with 1, or with 0 when there is none', () => {
  const run = (dir: string) => { const { status, stdout, stderr } = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' }); expect(stderr).toBe(''); return { status, lines: stdout.trimEnd().split('\n') } }
  expect(run(project())).toEqual({ status: 0, lines: ['Ready for a release.'] })
  expect(run(project({ LICENSE: undefined }))).toEqual({ status: 1, lines: ['There is no LICENSE file with a text.', 'The npm package would have no LICENSE.', 'The extension would have no LICENSE.'] })
})
test('people can find new versions, at an address that nobody on the way can change', () => {
  const problems = (brand: string | undefined) => notReady(project({ 'packages/engine/src/brand.ts': brand })), BASE = "export const REPOSITORY = 'https://example.com/a'\n"
  for (const brand of ["export const RELEASES = \"https://example.com\"", `${BASE}/** Where. */\nexport const RELEASES: string = \`\${REPOSITORY}/releases\`\n`, `${BASE}export const RELEASES = REPOSITORY + '/x'\n`, `${BASE}export const RELEASES = REPOSITORY`]) expect(problems(brand), brand).toEqual([])
  for (const brand of ["export const RELEASES: string = ''\n", 'export const RELEASES = ""', '', undefined, "export const RELEASES = 'http://example.com'", "export const RELEASES = 'example.com'", "export const RELEASES = `${NOWHERE}/x`", "const A = ''\nexport const RELEASES = `${A}/releases`", 'export const RELEASES = RELEASES']) expect(problems(brand), brand).toEqual(['packages/engine/src/brand.ts has no address for new versions that begins with https://.'])
})

test('a part of the Windows installer without a clear licence stops a release until the maintainer has decided about it', () => {
  const PARTS = 'scripts/installer/parts.json', part = (name: string, decision?: unknown) => ({ name, decision }), DECIDED = { date: '2026-01-02', sentence: 'It stays, and THIRD-PARTY.md says so.' }, check = (...unclear: unknown[]) => notReady(project({ [PARTS]: { parts: [], unclear } }))
  const says = (name: string) => `${name} goes into the Windows installer, and nobody knows its licence for sure. Decide one of three: keep it and say so openly, replace it with something else, or publish Windows as a zip without an installer. To keep it, write the date and a sentence into its "decision" in ${PARTS}. Otherwise take it out of the installer first, and then out of that list.`
  expect(check(part('One', DECIDED))).toEqual([]); expect(check(part('One', { date: '', sentence: '' }))).toEqual([says('One')])
  // Another part that turns out to be unclear needs a decision of its own.
  expect(check(part('One', DECIDED), part('Two'))).toEqual([says('Two')]); expect(check(part('One'), part('Two'))).toEqual([says('One'), says('Two')])
  for (const decision of [undefined, null, 'yes', true, {}, { ...DECIDED, date: '' }, { ...DECIDED, sentence: ' ' }, { date: DECIDED.date }, { ...DECIDED, date: 'soon' }, { ...DECIDED, date: '2026-02-31' }, { ...DECIDED, date: '2026-13-01' }, { ...DECIDED, sentence: 1 }]) expect(check(part('One', decision)), JSON.stringify(decision)).toEqual([says('One')])
  // Without the list nobody can tell.
  for (const text of [undefined, '{', 'null', '[]', '{}', '{"unclear":{}}', '{"unclear":[null]}']) expect(notReady(project({ [PARTS]: text })), String(text)).toEqual([`${PARTS} is missing or can't be read.`])
})
