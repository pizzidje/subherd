// The package that strangers get from npm: what is in it, and that it works once npm has installed it. npm runs without the
// network, and with a cache and a place to install into in a scratch folder.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { transform } from 'esbuild'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { APP_ID } from '@subherd/engine'
import { claudeWithPlugins, isWindows, type, typeAsShown } from '../../host/test/fake-command.js'
import { FakeClaude, says, user } from '../../engine/test/fake-claude.js'
import { makePackage } from '../package.mjs'
import { tooOld } from '../src/node-version.js'

const root = join(import.meta.dirname, '../../..')
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const manifest = json(join(import.meta.dirname, '../package.json'))
const filesIn = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(folder.length + 1).replaceAll('\\', '/')).sort()

// A space and signs, as user names have them. npm's own `.cmd` file can't stand in a folder with `&` in its name.
const scratch = mkdtempSync(join(tmpdir(), 'pack-')), odd = join(scratch, isWindows ? "José's $data (x)" : "José's $data & (x)")
const built = join(odd, 'package'), project = join(scratch, 'project'), prefix = join(odd, 'installed here'), cache = join(scratch, 'cache')

/** Folders that nobody has, for whatever runs here: none of it may read or write the user's own. */
const nobody = { HOME: join(scratch, 'home'), USERPROFILE: join(scratch, 'home'), CLAUDE_CONFIG_DIR: join(scratch, 'home', '.claude'), SUBHERD_HOME: join(scratch, 'home', '.subherd'), CLAUDE_CODE_PLUGIN_CACHE_DIR: join(scratch, 'home', '.claude', 'plugins') }

/** npm as a stranger has it: none of the settings of this computer or of the `npm test` that started us. */
function npm(args: string[], cwd: string, more: Record<string, string> = {}): string {
  const cli = process.env.npm_execpath ?? join(dirname(process.execPath), isWindows ? 'node_modules/npm/bin/npm-cli.js' : '../lib/node_modules/npm/bin/npm-cli.js')
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k))), ...nobody, ...more }
  const none = join(scratch, 'no-npmrc')
  return execFileSync(process.execPath, [cli, '--offline', '--cache', cache, '--userconfig', none, '--globalconfig', `${none}-global`, '--no-audit', '--no-fund', '--no-update-notifier', ...args], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

let missing: string[], file: string, packed: string[]
beforeAll(async () => {
  mkdirSync(prefix, { recursive: true }); mkdirSync(project)
  writeFileSync(join(project, 'LICENSE'), 'A stand-in for the licence.\n'); writeFileSync(join(project, 'THIRD-PARTY.md'), 'A stand-in.\n')
  missing = await makePackage({ out: built, from: project })
  const [result] = JSON.parse(npm(['pack', '--json', '--pack-destination', scratch], built))
  file = join(scratch, result.filename); packed = result.files.map((f: { path: string }) => f.path).sort()
  npm(['install', '--global', '--prefix', prefix, file], odd)
}, 120_000)
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }))

const installed = () => join(prefix, isWindows ? '' : 'lib', 'node_modules', APP_ID)

/** Runs the command that npm made, as a terminal would. */
function subherd(args: string[], env: Record<string, string> = {}) {
  const options = { encoding: 'utf8' as const, cwd: odd, env: { ...process.env, ...nobody, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}`, ...env } }
  return isWindows
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `""${join(prefix, `${APP_ID}.cmd`)}" ${args.join(' ')}"`], { ...options, windowsVerbatimArguments: true })
    : spawnSync(join(prefix, 'bin', APP_ID), args, options)
}

describe('what is in it', () => {
  test('dist, the README and the two files about rights, and nothing for contributors', () => {
    expect(missing).toEqual([])
    expect(packed).toEqual(['LICENSE', 'README.md', 'THIRD-PARTY.md', ...filesIn(join(root, 'packages/addon/.claude-plugin')).map((f) => `dist/addon/.claude-plugin/${f}`),
      ...filesIn(join(root, 'packages/addon/hooks')).map((f) => `dist/addon/hooks/${f}`), ...filesIn(join(root, 'packages/addon/skills')).map((f) => `dist/addon/skills/${f}`),
      ...['main.js', 'note.js', 'open.js', 'package.json', 'start.js'].map((f) => `dist/addon/app/${f}`), 'dist/addon/open.mjs',
      'dist/main.js', 'dist/start.js', 'package.json'].sort())
  })
  test('a manifest for strangers: nothing to install with it, and nothing that runs', () => {
    expect(json(join(built, 'package.json'))).toEqual({
      name: APP_ID, version: manifest.version, description: manifest.description, license: manifest.license, author: manifest.author, repository: manifest.repository, homepage: manifest.homepage, type: 'module',
      bin: { [APP_ID]: 'dist/main.js' }, engines: { node: '>=22.12' }, files: ['dist', 'README.md', 'LICENSE', 'THIRD-PARTY.md'],
    })
    expect(manifest.description).toMatch(/Claude Code/)
  })
  test('no other package brings its command: the desktop app has a name of its own on Linux', () => {
    const commands = Object.keys(json(join(built, 'package.json')).bin), { linux } = json(join(root, 'packages/desktop/electron-builder.json'))
    expect(commands).toEqual([APP_ID]); expect(linux.executableName).toBeTruthy(); expect(commands).not.toContain(linux.executableName)
  })
  test('no path of the computer that built it, and no source maps', () => {
    // Whole paths, from their first sign: without it `/tmp` on Linux would forbid the letters that `.tmp` has. A path of
    // Windows in a text of a program has each of its backslashes twice.
    const places = [scratch, realpathSync(scratch), root, userInfo().homedir].flatMap((place) => [place, place.replaceAll('\\', '/'), place.replaceAll('\\', '\\\\')])
    for (const path of filesIn(built)) {
      const text = readFileSync(join(built, path), 'utf8')
      for (const place of places) expect(text, path).not.toContain(place)
      expect(text, path).not.toContain('sourceMappingURL')
    }
  })
  test('the README has no link that only works in the project', () => {
    const text = readFileSync(join(built, 'README.md'), 'utf8')
    for (const [, target] of text.matchAll(/\]\(([^)]*)\)|^\[[^\]]*\]:\s*(\S+)/gm)) expect(target).toMatch(/^https:\/\//)
    for (const part of [`npm install -g ${APP_ID}`, `npx ${APP_ID}`, `npm uninstall -g ${APP_ID}`, `${APP_ID} addon --remove`, '22.12', `.${APP_ID}`, 'Anthropic']) expect(text).toContain(part)
  })
  test('the README names what is read of Claude Code, and that only "addon" opens its settings', () => {
    const text = readFileSync(join(built, 'README.md'), 'utf8').replace(/\s+/g, ' ')
    expect(text).toContain('plugins/installed_plugins.json'); expect(text).toContain("Only `subherd addon` opens Claude Code's `settings.json`")
  })
  test('without the two files it is still made, and says which are missing', async () => {
    const out = join(scratch, 'without'), empty = join(scratch, 'empty'); mkdirSync(empty)
    expect(await makePackage({ out, from: empty })).toEqual(['LICENSE', 'THIRD-PARTY.md'])
    expect(filesIn(out).filter((f) => !f.startsWith('dist/'))).toEqual(['README.md', 'package.json'])
  })
  test('the address of the project and its licence come from the manifest of the workspace, when it has them', async () => {
    const out = join(scratch, 'known'), known = { license: 'MIT', author: { name: 'Somebody' }, repository: 'https://example.com/r.git', homepage: 'https://example.com' }
    await makePackage({ out, from: project, manifest: { ...manifest, ...known } })
    expect(json(join(out, 'package.json'))).toMatchObject(known)
    await makePackage({ out, from: project, manifest: { version: '2.0.0', description: 'x' } })
    expect(Object.keys(json(join(out, 'package.json')))).not.toEqual(expect.arrayContaining(['license']))
  })
})

describe('once npm has installed it', { timeout: 60_000 }, () => {
  const fake = new FakeClaude()
  beforeAll(() => { fake.meta('a1', { agentType: 'my-agent', description: 'private title' }); fake.add(fake.log('a1'), user('go'), says('m1', { output: 50 })) })
  afterAll(() => fake.remove())
  const data = join(odd, 'data'), env = { CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: data, CLAUDE_CODE_PLUGIN_CACHE_DIR: join(fake.claudeDir, 'plugins') }

  test('--version says the version alone', () => { const { stdout, stderr, status } = subherd(['--version']); expect([stdout, stderr, status]).toEqual([`${manifest.version}\n`, '', 0]) })
  test('--help', () => { const { stdout, status } = subherd(['--help']); expect(stdout).toMatch(new RegExp(`^Usage: ${APP_ID} `, 'm')); expect(stdout).toContain('--version'); expect(status).toBe(0) })
  test('--plain lists the made-up agents', () => { const { stdout, stderr, status } = subherd(['--plain'], env); expect(stdout).toMatch(/my-agent +Working/); expect(stdout).not.toContain('private'); expect([stderr, status]).toEqual(['', 0]) })
  test('an unknown option is named, and is an error', () => { const { stdout, stderr, status } = subherd(['--stil']); expect(stderr).toContain('Unknown option: --stil\n'); expect([stdout, status]).toEqual(['', 1]) })
  test('npx runs it from the file', () => { expect(npm(['exec', '--yes', `--package=${file}`, '--', APP_ID, '--version'], odd)).toBe(`${manifest.version}\n`) })

  test('started by npx, it names the command that such a user has', () => {
    const shown = npm(['exec', '--yes', `--package=${file}`, '--', APP_ID, 'addon'], odd, env)
    expect(shown).toContain(`To see how to remove it: npx ${APP_ID} addon --remove\n`)
    expect(subherd(['addon'], env).stdout).toContain(`To see how to remove it: ${APP_ID} addon --remove\n`)
  })

  test('"addon" places the add-on in the data folder and prints commands that install and remove it', async () => {
    const claude = claudeWithPlugins(mkdtempSync(join(scratch, 'claude-')))
    const shown = (...args: string[]) => { const { stdout, status } = subherd(['addon', ...args], env); expect(status).toBe(0); return stdout.split('\n').filter((l) => l.startsWith('claude ')).join('\n') }
    expect((await typeAsShown(shown(), claude.bin)).code).toBe(0)
    expect(claude.state()).toEqual({ sources: { [APP_ID]: join(data, 'addon') }, plugins: [`${APP_ID}@${APP_ID}`] })
    expect((await type('claude start-agent', claude.bin)).out).toContain('[[plan]]')
    expect((await typeAsShown(shown('--remove'), claude.bin)).code).toBe(0); expect(claude.state()).toEqual({ sources: {}, plugins: [] })
  })
})

describe('an old Node', { timeout: 60_000 }, () => {
  test.each(['12.22.12', '18.19.1', '18.20.8', '20.19.0', '22.11.0'])('%s is told what is needed', (version) => expect(tooOld(version)).toBe(`Subherd needs Node 22.12 or later. You have ${version}.`))
  test.each(['22.12.0', '22.13.1', '23.0.0', '24.0.0', '24.4.1'])('%s is new enough', (version) => expect(tooOld(version)).toBeUndefined())
  /** Runs the installed first file as if Node were of another version. */
  const as = (version: string, file: string) => spawnSync(process.execPath, ['--import', `data:text/javascript,Object.defineProperty(process,'versions',{value:{...process.versions,node:'${version}'}})`, file, '--version'], { encoding: 'utf8', env: { ...process.env, ...nobody } })
  test('gets the sentence and 1, and the app is not even loaded', () => {
    const alone = mkdtempSync(join(scratch, 'alone-'))
    cpSync(join(installed(), 'package.json'), join(alone, 'package.json')); cpSync(join(installed(), 'dist/main.js'), join(alone, 'dist/main.js'))
    const { stdout, stderr, status } = as('18.19.1', join(alone, 'dist/main.js'))
    expect([stdout, stderr, status]).toEqual(['', 'Subherd needs Node 22.12 or later. You have 18.19.1.\n', 1])
    expect(existsSync(join(alone, 'dist/start.js'))).toBe(false)
    expect(as('24.0.0', join(installed(), 'dist/main.js')).stdout).toBe(`${manifest.version}\n`)
  })
  test('can read the first file: it has no syntax that is newer than Node 12, and imports nothing before the check', async () => {
    const code = readFileSync(join(installed(), 'dist/main.js'), 'utf8')
    const rewritten = async (target: string) => (await transform(code, { loader: 'js', format: 'esm', target })).code
    // What Node 12 couldn't read, esbuild would have to write in another way.
    expect(await rewritten('node12.20')).toBe(await rewritten('esnext'))
    expect(code).not.toMatch(/^\s*import[\s{*"']/m)
  })
})
