// The .vsix that the two stores get: what is in it, and what its manifest and its page say. Packing needs no network. The files
// about rights come from a scratch folder, because the root of the project gets them only later.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { APP_ID, APP_NAME, REPOSITORY } from '../../engine/src/brand.js'
import { makePackage } from '../package.mjs'

const root = join(import.meta.dirname, '../../..')
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const manifest = json(join(import.meta.dirname, '../package.json'))
const filesIn = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(folder.length + 1).replaceAll('\\', '/')).sort()

/** A .vsix is a zip file: its table of contents is at the end. */
function unzip(bytes: Buffer): Map<string, Buffer> {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  const files = new Map<string, Buffer>()
  for (let at = bytes.readUInt32LE(end + 16), left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    const method = bytes.readUInt16LE(at + 10), size = bytes.readUInt32LE(at + 20), name = bytes.readUInt16LE(at + 28), local = bytes.readUInt32LE(at + 42)
    const from = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28), data = bytes.subarray(from, from + size)
    files.set(bytes.toString('utf8', at + 46, at + 46 + name), method === 0 ? data : inflateRawSync(data))
    at += 46 + name + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32)
  }
  return files
}

const scratch = mkdtempSync(join(tmpdir(), 'vsix-')), odd = join(scratch, "José's $data (x)"), project = join(scratch, 'project'), vsix = join(odd, 'made.vsix')
/** The system's temporary folder, while the package is made. */
const temporary = join(odd, 'temporary')
const inTemporary = async <T>(work: () => Promise<T>): Promise<T> => {
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, temporary)
  try { return await work() } finally { vi.unstubAllEnvs() }
}
/** What the folder that is packed from would be, if it stayed. */
const left = () => readdirSync(temporary).filter((name) => name.startsWith(`${APP_ID}-`))
const ADDON = [...['.claude-plugin', 'hooks', 'skills'].flatMap((part) => filesIn(join(root, 'packages/addon', part)).map((f) => `dist/addon/${part}/${f}`)),
  // The program of `/subherd:open`, which is built.
  ...['open.mjs', 'app/main.js', 'app/note.js', 'app/open.js', 'app/package.json', 'app/start.js'].map((f) => `dist/addon/${f}`)]
const DIST = ['dist/engine-process.mjs', 'dist/extension.cjs', 'dist/screens.css', 'dist/screens.js', ...ADDON]
const RIGHTS = { LICENSE: 'A stand-in for the licence.\n', 'THIRD-PARTY.md': 'A stand-in.\n', 'CHANGELOG.md': '# A stand-in\n' }

let missing: string[], inside: Map<string, Buffer>
beforeAll(async () => {
  mkdirSync(project); mkdirSync(temporary, { recursive: true })
  for (const [name, text] of Object.entries(RIGHTS)) writeFileSync(join(project, name), text)
  missing = await inTemporary(() => makePackage({ from: project, vsix }))
  inside = unzip(readFileSync(vsix))
}, 180_000)
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }))

const text = (path: string) => inside.get(path)!.toString('utf8')

test('the .vsix has the built files, the icons, the page and the files about rights, and nothing else', () => {
  expect(missing).toEqual([])
  expect([...inside.keys()].sort()).toEqual(['[Content_Types].xml', 'extension.vsixmanifest',
    ...['LICENSE.txt', 'THIRD-PARTY.md', 'changelog.md', 'icon.png', 'icon.svg', 'package.json', 'readme.md', ...DIST].map((f) => `extension/${f}`)].sort())
  expect(ADDON).toContain('dist/addon/skills/open/SKILL.md'); expect(ADDON).toContain('dist/addon/.claude-plugin/plugin.json'); expect(ADDON).toContain('dist/addon/hooks/hooks.json')
})

test('the manifest has what the stores ask for, and nothing private', () => {
  const packed = JSON.parse(text('extension/package.json'))
  expect(packed).toMatchObject({
    name: APP_ID, displayName: APP_NAME, publisher: 'subherd', version: manifest.version, preview: true, license: 'MIT', icon: 'icon.png', categories: ['Other', 'Visualization'],
    repository: { type: 'git', url: `${REPOSITORY}.git` }, homepage: `${REPOSITORY}#readme`, bugs: { url: `${REPOSITORY}/issues` },
  })
  expect(packed).not.toHaveProperty('private'); expect(packed).not.toHaveProperty('devDependencies')
  expect(packed.contributes).toEqual(manifest.contributes); expect(packed.author).toEqual(manifest.author)
  const listed = text('extension.vsixmanifest')
  expect(listed).toContain('Publisher="subherd"'); expect(listed).toMatch(/GalleryFlags>[^<]*Preview/); expect(listed).toContain('extension/icon.png')
})

test('the icon is the drawn one', () => { expect(inside.get('extension/icon.png')!.equals(readFileSync(join(root, 'packages/vscode/icon.png')))).toBe(true) })

test('no path of the computer that packed it, and no source maps', () => {
  const places = [scratch, realpathSync(scratch), root, homedir(), userInfo().homedir].flatMap((place) => [place, place.replaceAll('\\', '/'), JSON.stringify(place).slice(1, -1)])
  for (const [path, bytes] of inside) {
    const all = bytes.toString('utf8')
    for (const place of places) expect(all, path).not.toContain(place)
    expect(all, path).not.toContain('sourceMappingURL')
  }
})

/** What vsce made of the README, which is the page in the store. */
const links = () => [...text('extension/readme.md').matchAll(/(!?)\[[^\]]*\]\(([^)]*)\)/g)].map(([, image, target]) => ({ image: image === '!', target: target! }))
const RAW = `${REPOSITORY}/raw/HEAD/`

test('every link on the page in the store leads somewhere from there', () => {
  for (const { target } of links()) expect(target).toMatch(/^(https:\/\/|#)/)
  expect(text('extension/readme.md')).not.toMatch(/<img|^\[[^\]]*\]:/m)
})

test('the page has two or three pictures, which are in the repository, small, and not in the .vsix', () => {
  const pictures = links().filter((l) => l.image).map((l) => l.target)
  expect(pictures.length).toBeGreaterThanOrEqual(2); expect(pictures.length).toBeLessThanOrEqual(3)
  for (const url of pictures) {
    expect(url.startsWith(`${RAW}docs/pictures/`), url).toBe(true)
    const bytes = readFileSync(join(root, url.slice(RAW.length)))
    expect(bytes.length, url).toBeLessThanOrEqual(300 * 1024)
    // Nothing but the picture: a text or time chunk could name the computer.
    const chunks: string[] = []
    for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) chunks.push(bytes.toString('latin1', at + 4, at + 8))
    expect(chunks.filter((c) => !['IHDR', 'PLTE', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'pHYs'].includes(c)), url).toEqual([])
  }
  expect([...inside.keys()].filter((f) => f.includes('pictures'))).toEqual([])
})

test('the README in the project names pictures and documents so that they are found there too', () => {
  const source = readFileSync(join(root, 'packages/vscode/README.md'), 'utf8')
  const targets = [...source.matchAll(/\]\(([^)#]+)(#[^)]*)?\)/g)].map(([, target]) => target!).filter((t) => !t.startsWith('https://'))
  expect(targets).toContain('../../docs/privacy.md')
  for (const target of targets) expect(existsSync(join(root, 'packages/vscode', target)), target).toBe(true)
})

const paragraphs = () => text('extension/readme.md').split(/\n\n+/)

test('the first picture shows the list and the dashboard in VS Code, and says what the percentages need', () => {
  const at = paragraphs().findIndex((p) => p.startsWith('!['))
  expect(paragraphs()[at]).toContain('docs/pictures/vscode.png')
  for (const part of ['add-on', 'tokens', 'Everything else works without it']) expect(paragraphs()[at + 1]).toContain(part)
})

test('beside what it needs it says how little it was tried', () => {
  expect(paragraphs().find((p) => p.includes('1.101'))!.replace(/\s+/g, ' ')).toContain('used by hand only on a Mac')
})

test('the page does not say that it never starts with VS Code, because a tab in front does', () => {
  const all = text('extension/readme.md').replace(/\s+/g, ' ')
  expect(all).not.toContain('not with VS Code')
  expect(all).toContain('a dashboard that comes back with VS Code because it was in front when you closed it')
  expect(all).not.toContain('it comes back and starts with it')
})

test('the page names the record of plugins that is read, and not the settings of Claude Code', () => {
  const all = text('extension/readme.md').replace(/\s+/g, ' ')
  expect(all).toContain('plugins/installed_plugins.json'); expect(all).toContain("It doesn't open Claude Code's `settings.json`"); expect(all).toContain('CLAUDE_CODE_PLUGIN_CACHE_DIR')
})

test('the line in the stores says that it is unofficial, and the words to find it by name nobody as its maker', () => {
  const { description, keywords } = JSON.parse(text('extension/package.json')) as { description: string; keywords: string[] }
  expect(description).toMatch(/^Unofficial\./); expect(description).not.toMatch(/\blogs\b/)
  // The Marketplace takes 30 at most.
  expect(keywords.length).toBeGreaterThanOrEqual(4); expect(keywords.length).toBeLessThanOrEqual(30)
  expect(keywords).toContain('subagents'); expect(keywords.filter((k) => /^(claude|anthropic)$/i.test(k))).toEqual([])
})

test('the page says what a stranger must know', () => {
  const page = text('extension/readme.md')
  for (const part of ['Anthropic', 'unofficial', '1.101', 'SSH', 'WSL', 'container', 'CLAUDE_CONFIG_DIR', '~/.subherd', 'SUBHERD_HOME', 'It costs tokens in every project', 'one more turn of your session', 'Help agents while they work',
    'claude plugin uninstall subherd@subherd', 'claude plugin marketplace remove subherd', `${APP_NAME}: Open Dashboard`, 'no network requests']) expect(page).toContain(part)
})

/** Every package.json under the extension's folder that has a name, but for those of other people. npm refuses one without, as the add-on's program has it. */
const manifests = () => readdirSync(join(import.meta.dirname, '..'), { recursive: true, encoding: 'utf8' }).filter((f) => /(^|[\\/])package\.json$/.test(f) && !f.includes('node_modules') && 'name' in json(join(import.meta.dirname, '..', f)))

test('nothing that npm could publish is left behind, also after an error', async () => {
  expect(left()).toEqual([]); expect(manifests()).toEqual(['package.json']); expect(manifest.private).toBe(true)
  // The folder is built by then, and vsce can't write where a file is.
  writeFileSync(join(odd, 'a file'), '')
  await expect(inTemporary(() => makePackage({ from: project, vsix: join(odd, 'a file', 'x.vsix') }))).rejects.toThrow()
  expect(left()).toEqual([]); expect(manifests()).toEqual(['package.json'])
}, 120_000)

test('a .vsix of an earlier build does not stay, also when this one fails', async () => {
  const out = join(odd, 'old'), broken = join(scratch, 'broken'); mkdirSync(out); mkdirSync(join(broken, 'LICENSE'), { recursive: true })
  for (const name of [`${APP_ID}-0.0.1.vsix`, `${APP_ID}-${manifest.version}.vsix`, 'another.vsix']) writeFileSync(join(out, name), 'old')
  await expect(inTemporary(() => makePackage({ from: broken, vsix: join(out, `${APP_ID}-${manifest.version}.vsix`) }))).rejects.toThrow()
  expect(readdirSync(out)).toEqual(['another.vsix']); expect(left()).toEqual([])
}, 120_000)

test('without the files about rights it is still packed, and says which are missing', async () => {
  const empty = join(scratch, 'empty'), file = join(scratch, 'without.vsix'); mkdirSync(empty)
  expect(await makePackage({ from: empty, vsix: file })).toEqual(['LICENSE', 'THIRD-PARTY.md', 'CHANGELOG.md'])
  expect([...unzip(readFileSync(file)).keys()].filter((f) => !f.includes('/dist/')).sort()).toEqual(['[Content_Types].xml', 'extension.vsixmanifest', 'extension/icon.png', 'extension/icon.svg', 'extension/package.json', 'extension/readme.md'])
}, 120_000)


test('what is saved does not sound as if no task or result were ever stored', () => {
  const saved = text('extension/readme.md').split('## What is saved')[1]!.split('\n## ')[0]!.replace(/\s+/g, ' ')
  for (const part of ['path of the project', 'no prompts, commands or results', 'what the agent wrote about it']) expect(saved).toContain(part)
})

test('words that are the app\'s own are explained where they first stand', () => {
  const all = text('extension/readme.md').replace(/\s+/g, ' ')
  expect(all).toContain('their mascots (small drawn characters, one for each agent)')
  expect(all).toContain('an improvement agent (a subagent of your own that scores the others)')
})
