// The plugin that strangers install: what is in it, and that `/subherd:open` and the hooks work from a folder with spaces and signs in
// its name. Not with every sign: `$`, a backtick and a double quote mean something to a shell, also between double quotes. No test
// opens a window: no-window.cjs puts a stand-in in the place of every opener, and on Windows it is told not to look for one.
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { transform } from 'esbuild'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { ANNOUNCEMENT, FAILING_NOTE, stopReason } from '../../engine/src/note-text.js'
import { FakeClaude, says, user } from '../../engine/test/fake-claude.js'
import { placeAddon } from '../../host/src/addon.js'
import { claudeWithPlugins, fakeClaude, isWindows, run, type, typeInPowerShell } from '../../host/test/fake-command.js'
import { tooOld } from '../../terminal/src/node-version.js'
import { buildPlugin, exportPlugin } from '../build.mjs'
import { copyAddon } from '../copy.mjs'

const root = join(import.meta.dirname, '../../..'), here = join(import.meta.dirname, '..')
const read = (...path: string[]) => readFileSync(join(...path), 'utf8'), json = (...path: string[]) => JSON.parse(read(...path))
const filesIn = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(folder.length + 1).replaceAll('\\', '/')).sort()
const PARTS = ['.claude-plugin/marketplace.json', '.claude-plugin/plugin.json', 'app/main.js', 'app/note.js', 'app/open.js', 'app/package.json', 'app/start.js', 'hooks/checklist.json', 'hooks/hooks.json', 'open.mjs', 'skills/open/SKILL.md'], ICON = '.claude-plugin/icon.png'

const POWERSHELL = `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
/** Each shell in which Claude Code may run a hook and that this system has, with how it gets a line. */
const SHELLS = (isWindows
  ? [['PowerShell', POWERSHELL, (line: string) => ['-NoProfile', '-OutputFormat', 'Text', '-EncodedCommand', Buffer.from(line, 'utf16le').toString('base64')]], ['Git Bash', 'C:\\Program Files\\Git\\bin\\bash.exe', (line: string) => ['-c', line]]]
  : ['sh', 'dash', 'bash', 'zsh'].map((name) => [name, ['/bin', '/usr/bin'].map((folder) => join(folder, name)).find((path) => existsSync(path)) ?? '', (line: string) => ['-c', line]])
).filter(([, path]) => existsSync(path as string)) as [string, string, (line: string) => string[]][]

const makePipe = (path: string) => spawnSync('mkfifo', [path]).status === 0
/** Windows has no pipes that are files. Git's `mkfifo` makes something else there, and says that it worked. */
const canPipe = !isWindows && (() => { const folder = mkdtempSync(join(tmpdir(), 'pipe-')); try { return makePipe(join(folder, 'x')) } finally { rmSync(folder, { recursive: true, force: true }) } })()

const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'plugin-'))), plugin = join(scratch, "José María's (x) & 100%", 'plugin'), rights = join(scratch, 'rights')
let missing: string[]
beforeAll(async () => {
  // A command that forgets a folder must end up here, never in the folders of whoever runs the tests.
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(scratch, 'nobody')); vi.stubEnv('SUBHERD_HOME', join(scratch, 'nobody')); vi.stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', join(scratch, 'nobody', 'plugins'))
  mkdirSync(rights); writeFileSync(join(rights, 'LICENSE'), 'A stand-in for the licence.\n'); writeFileSync(join(rights, 'THIRD-PARTY.md'), 'A stand-in.\n')
  missing = await buildPlugin({ out: plugin, from: rights })
}, 60_000)
afterAll(() => { vi.unstubAllEnvs(); rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }) })

describe('what is in it', () => {
  test('all that Claude Code and the app need, the README and the two files about rights, and nothing else', () => {
    expect(missing).toEqual([]); expect(filesIn(plugin)).toEqual([...PARTS, ICON, 'LICENSE', 'README.md', 'THIRD-PARTY.md'].sort()); expect(read(plugin, 'LICENSE')).toBe('A stand-in for the licence.\n')
  })
  test('no path of the computer that built it, no source maps, and nothing it would have to install', () => {
    const places = [scratch, root, userInfo().homedir].flatMap((place) => [place, place.replaceAll('\\', '/')])
    for (const path of filesIn(plugin)) { const text = read(plugin, path); for (const place of places) expect(text, path).not.toContain(place); expect(text, path).not.toContain('sourceMappingURL') }
    // Claude Code installs packages for a plugin with a manifest of npm at its top.
    expect(existsSync(join(plugin, 'package.json'))).toBe(false); expect(json(plugin, 'app', 'package.json')).toEqual({ type: 'module' })
    for (const file of ['main.js', 'start.js', 'open.js', 'note.js']) for (const [, name] of read(plugin, 'app', file).matchAll(/^import .*?from "([^"]+)"/gm)) expect(name, file).toMatch(/^(node:|\.\/start\.js$)|^(crypto|fs|os|path|util|url|child_process|events|stream)(\/|$)/)
  })
  test('built twice it is the same', async () => {
    const again = join(scratch, 'again'); await buildPlugin({ out: again, from: rights }); expect(filesIn(again)).toEqual(filesIn(plugin)); for (const file of filesIn(again)) expect(readFileSync(join(again, file)).equals(readFileSync(join(plugin, file))), file).toBe(true)
  }, 30_000)
  test('a build replaces all of the one before', async () => { const out = join(scratch, 'old'); mkdirSync(out); writeFileSync(join(out, 'left.txt'), ''); expect(await buildPlugin({ out, from: join(scratch, 'nothing') })).toEqual(['LICENSE', 'THIRD-PARTY.md']); expect(filesIn(out)).toEqual([...PARTS, ICON, 'README.md'].sort()) }, 30_000)
  test('every app has the same parts beside it, so that the ID and the command are the same wherever it came from', async () => {
    const dist = join(scratch, 'an app'); await copyAddon(dist); expect(filesIn(join(dist, 'addon'))).toEqual(PARTS); for (const file of PARTS) expect(read(dist, 'addon', file), file).toBe(read(plugin, file))
    const data = join(scratch, 'data of an app'); await placeAddon(join(dist, 'addon'), data); expect(filesIn(join(data, 'addon'))).toEqual(PARTS)
  }, 30_000)
  test('one version everywhere, and none in the files that offer it, because Claude Code would have to choose', () => {
    const { version } = json(plugin, '.claude-plugin', 'plugin.json'); expect([json(here, 'package.json').version, json(root, 'packages/terminal/package.json').version]).toEqual([version, version])
    for (const file of [join(root, '.claude-plugin', 'marketplace.json'), join(plugin, '.claude-plugin', 'marketplace.json')]) expect(read(file)).not.toContain('"version"')
  })
  test('its picture is the one of the desktop app, a square of a size that the directory takes', () => {
    const picture = readFileSync(join(plugin, ICON)); expect(picture.equals(readFileSync(join(root, 'packages/desktop/icons/icon.png')))).toBe(true); const [width, height] = [picture.readUInt32BE(16), picture.readUInt32BE(20)]; expect(width).toBe(height); expect(width).toBeGreaterThanOrEqual(512); expect(width).toBeLessThanOrEqual(2048)
    expect(existsSync(join(here, ICON))).toBe(false)
  })
  test('it names its author, and nothing more about him', () => {
    expect(json(plugin, '.claude-plugin', 'plugin.json').author).toEqual({ name: 'Diego' }); for (const file of [join(root, '.claude-plugin', 'marketplace.json'), join(plugin, '.claude-plugin', 'marketplace.json')]) expect(json(file).owner).toEqual({ name: 'Diego' })
    expect(json(plugin, '.claude-plugin', 'plugin.json').description).toContain('/subherd:open')
  })
  test('the README says that it is unofficial, what it costs, and how to update and remove it', () => {
    const text = read(plugin, 'README.md'); for (const part of ['nofficial', 'Anthropic', '/subherd:open', 'tokens', '22.12', 'claude plugin update subherd@subherd', 'claude plugin uninstall subherd@subherd', 'claude plugin marketplace remove subherd', '.subherd', 'claude plugin marketplace add pizzidje/subherd', 'npx subherd', 'Git for Windows', 'untried', 'agent files', 'improvement', 'installed_plugins.json', 'Help agents while they work', 'npx subherd notes off', 'all projects']) expect(text).toContain(part)
    for (const [, target] of text.matchAll(/\]\(([^)]*)\)/g)) expect(target).toMatch(/^https:\/\//)
  })
})

test('the pages of the add-on, the terminal app and the extension say the same about what is read', () => {
  const said = ['addon', 'terminal', 'vscode'].map((name) => /It reads Claude Code's logs.*? names\)\./.exec(read(root, 'packages', name, 'README.md').replace(/\s+/g, ' '))?.[0])
  expect(said[0]).toBeTruthy(); expect(new Set(said).size).toBe(1)
  for (const part of ['CLAUDE_CONFIG_DIR', '.claude/agents', 'improvement agent', 'plugins/installed_plugins.json', 'CLAUDE_CODE_PLUGIN_CACHE_DIR']) expect(said[0]).toContain(part)
})

describe('the public repository', () => {
  const offer = json(root, '.claude-plugin', 'marketplace.json')
  test('offers the plugin under the same ID as the apps do, from a folder that is only there after the export', () => {
    expect([offer.name, offer.owner.name, offer.plugins.map((p: { name: string; source: string }) => [p.name, p.source])]).toEqual(['subherd', 'Diego', [['subherd', './plugin']]]); expect(offer.description).toBeTruthy()
    expect(offer.plugins[0].description).toBe(json(plugin, '.claude-plugin', 'marketplace.json').plugins[0].description)
  })
  test('the export puts the finished plugin where the offer points', async () => {
    const out = join(scratch, 'public'); mkdirSync(join(out, '.claude-plugin'), { recursive: true }); copyFileSync(join(root, '.claude-plugin', 'marketplace.json'), join(out, '.claude-plugin', 'marketplace.json'))
    expect(await exportPlugin(out, { from: rights })).toEqual([]); expect(filesIn(join(out, 'plugin'))).toEqual(filesIn(plugin)); for (const file of filesIn(plugin)) expect(read(out, 'plugin', file), file).toBe(read(plugin, file))
  }, 30_000)
  test('an offer that points out of the repository is refused', async () => {
    for (const source of ['../elsewhere', './', '/somewhere', 'owner/repo']) {
      const out = join(scratch, 'wrong'); mkdirSync(join(out, '.claude-plugin'), { recursive: true }); writeFileSync(join(out, 'mine.txt'), ''); writeFileSync(join(out, '.claude-plugin', 'marketplace.json'), JSON.stringify({ plugins: [{ source }] })); await expect(exportPlugin(out, { from: rights }), source).rejects.toThrow(); expect(existsSync(join(out, 'mine.txt'))).toBe(true)
    }
  })
  test('in this repository Claude Code loads and offers nothing by itself', () => {
    for (const file of ['.claude/settings.json', '.claude/skills', '.mcp.json', 'hooks/hooks.json', '.claude-plugin/plugin.json']) expect(existsSync(join(root, file)), file).toBe(false)
  })
})

describe('/subherd:open', { timeout: 60_000 }, () => {
  const fake = new FakeClaude(), data = join(fake.root, "José's $data"), tools = join(scratch, 'tools'), asked = join(scratch, 'asked.jsonl')
  let openers: string
  beforeAll(() => {
    fake.meta('a1', { agentType: 'my-agent', description: 'private title' }); fake.add(fake.log('a1'), user('go'), says('m1', { output: 50 }))
    mkdirSync(tools); const bin = fakeClaude(tools, '', `fs.appendFileSync(${JSON.stringify(asked)}, JSON.stringify(args) + '\\n'); process.exit(fs.existsSync(${JSON.stringify(join(tools, 'fails'))}) ? 1 : 0)`)
    openers = join(tools, 'openers'); mkdirSync(openers); if (!isWindows) for (const name of ['open', 'x-terminal-emulator', 'gnome-terminal', 'konsole', 'xterm']) { copyFileSync(join(bin, 'claude'), join(openers, name)); chmodSync(join(openers, name), 0o755) }
  })
  beforeEach(() => { for (const path of [asked, join(tools, 'fails'), data]) rmSync(path, { recursive: true, force: true }) })
  afterAll(() => fake.remove())
  /** What Claude Code gives a command of a skill, without anything of the computer that could open a window. */
  const env = (more: Record<string, string> = {}): NodeJS.ProcessEnv => ({
    ...(isWindows ? { SystemRoot: process.env.SystemRoot, SUBHERD_BACKGROUND: '1' } : { DISPLAY: ':0' }), HOME: scratch, USERPROFILE: scratch, PATH: openers, OPENERS: openers, NODE_OPTIONS: `-r ${JSON.stringify(join(import.meta.dirname, 'no-window.cjs'))}`, CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: data, CLAUDECODE: '1', ...more,
  })
  const call = (more?: Record<string, string>, folder = plugin, node: string[] = []) => { const { stdout, stderr, status } = spawnSync(process.execPath, [...node, join(folder, 'open.mjs')], { encoding: 'utf8', env: env(more), cwd: scratch }); return { said: stdout, stderr, status } }
  const windows = () => (existsSync(asked) ? read(asked).trim().split('\n').map((l) => JSON.parse(l) as string[]) : [])
  const LISTED = /my-agent +Working/

  test.skipIf(isWindows)('opens the app in a window of its own, with the logs of this session, and says so in one sentence', async () => {
    expect(call()).toEqual({ said: 'Subherd opened in a new terminal window.\n', stderr: '', status: 0 }); const [first] = windows(); expect(windows()).toHaveLength(1)
    const { code, out } = await run('/bin/sh', [first!.at(-1)!], openers, { env: { CLAUDE_CONFIG_DIR: join(scratch, 'wrong'), SUBHERD_HOME: join(scratch, 'wrong') } }); expect(code).toBe(0); expect(out).toMatch(LISTED); expect(out).not.toContain('private')
  })
  test('without a window it prints the command, and that works', async () => {
    writeFileSync(join(tools, 'fails'), ''); const { said, status } = call(); expect(status).toBe(0); const [sentence, ...command] = said.trimEnd().split('\n'); expect(sentence).toMatch(/^Subherd can't open a window here/); expect(command).toHaveLength(1)
    const { code, out } = await (isWindows ? typeInPowerShell : type)(command[0]!, openers); expect(code).toBe(0); expect(out).toMatch(LISTED)
  })
  test('over SSH it does not even try', () => { expect(call({ SSH_CONNECTION: '10.0.0.1 1 10.0.0.2 22' }).said).toMatch(/^Subherd can't open a window here/); expect(windows()).toEqual([]) })
  test('a second call opens a second window and leaves the first alone', () => {
    if (isWindows) return; call(); const script = windows()[0]!.at(-1)!, before = read(script); expect(call().said).toBe('Subherd opened in a new terminal window.\n'); expect(windows()).toHaveLength(2); expect(read(script)).toBe(before)
  })
  test('it writes nothing into its own folder or the Claude folder', () => {
    const look = (folder: string) => (readdirSync(folder, { recursive: true }) as string[]).sort().map((f) => { const { ino, mtimeMs, size } = statSync(join(folder, f)); return [f, ino, mtimeMs, size] })
    const before = [look(plugin), look(fake.claudeDir)]; call(); expect([look(plugin), look(fake.claudeDir)]).toEqual(before)
  })
  test('the app inside finds the add-on around it, also when it was started from there', () => {
    const { stdout, status } = spawnSync(process.execPath, [join(plugin, 'app', 'main.js'), 'addon'], { encoding: 'utf8', env: env() }); expect(status).toBe(0); expect(stdout).toContain('claude plugin marketplace add '); expect(filesIn(join(data, 'addon'))).toEqual([...PARTS, ICON].sort())
  })
  test('words after the command change nothing', () => { const { stdout } = spawnSync(process.execPath, [join(plugin, 'open.mjs'), '--help', '; echo x'], { encoding: 'utf8', env: env({ SSH_TTY: 'x' }) }); expect(stdout).toBe(call({ SSH_TTY: 'x' }).said) })

  const as = (version: string) => ['--import', `data:text/javascript,Object.defineProperty(process,'versions',{value:{...process.versions,node:'${version}'}})`]
  test.each(['12.22.12', '18.19.1', '20.19.0', '22.11.0'])('Node %s is too old, which it says in one sentence', (version) => {
    const { said, stderr, status } = call({}, plugin, as(version)); expect([said, stderr, status]).toEqual([`Subherd needs Node 22.12 or later, and this is ${version}, so get a newer one from https://nodejs.org.\n`, '', 0]); expect(windows()).toEqual([]); expect(tooOld(version)).toContain('needs Node 22.12 or later')
  })
  test.each(['22.12.0', '23.0.0', '24.4.1'])('Node %s is new enough, as for the app itself', (version) => { expect(tooOld(version)).toBeUndefined(); expect(call({ SSH_TTY: 'x' }, plugin, as(version)).said).toMatch(/^Subherd can't open a window/) })
  test('an old Node can read the first file', async () => {
    const code = read(plugin, 'open.mjs'), rewritten = async (target: string) => (await transform(code, { loader: 'js', format: 'esm', target })).code
    expect(await rewritten('node12.20')).toBe(await rewritten('esnext')); expect(code).not.toMatch(/^\s*import[\s{*"']/m)
  })
  test('a plugin that is not complete says so, without the error itself', async () => {
    const half = join(scratch, 'half'); await cp(plugin, half, { recursive: true }); rmSync(join(half, 'app'), { recursive: true }); const { said, stderr, status } = call({}, half)
    expect([said, stderr, status]).toEqual(['Subherd could not start, because a part of the plugin is missing or damaged.\n', '', 0])
  })

  const skill = read(here, 'skills', 'open', 'SKILL.md'), [, header, body] = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(skill)!
  const command = /!`([^`]+)`/.exec(body!)![1]!
  test('only the user can call it, it takes no words, and its commands are the only ones allowed beforehand', () => {
    expect(header).toMatch(/^name: open$/m); expect(header).toMatch(/^disable-model-invocation: true$/m); expect(header).toMatch(/^description: .*\bSubherd\b/m); expect(skill).not.toMatch(/\$ARGUMENTS|\$\d|argument-hint/); expect(body!.match(/!`/g)).toHaveLength(1)
    const allowed = header!.split('\n').filter((l) => l.startsWith('  - ')).map((l) => l.slice(4)); expect(allowed.every((rule) => !rule.includes('*'))).toBe(true)
    for (const part of command.split('; ')) expect(allowed).toContain(`Bash(${part})`); expect(command.split('; ')[0]).toBe('node "${CLAUDE_PLUGIN_ROOT}/open.mjs"')
  })
  test('it asks for one sentence, and says what is wrong when Node is missing', () => { expect(body).toContain('Node 22.12'); expect(body).toMatch(/exactly/i); expect(body!.length).toBeLessThan(700) })
  /** Puts the folder in as Claude Code does, which is text for text. */
  const typed = (folder: string) => command.replaceAll('${CLAUDE_PLUGIN_ROOT}', isWindows ? folder.replaceAll('\\', '/') : folder)
  const start = (bin: string) => run(isWindows ? POWERSHELL : '/bin/sh', isWindows ? ['-NoProfile', '-EncodedCommand', Buffer.from(typed(plugin), 'utf16le').toString('base64')] : ['-c', typed(plugin)], bin, { env: { ...env({ SSH_TTY: 'x' }), PATH: bin } as Record<string, string> })
  test('the line in it works from a folder with spaces and signs', async () => {
    const bin = join(scratch, 'node here'); mkdirSync(bin); if (isWindows) copyFileSync(process.execPath, join(bin, 'node.exe')); else { writeFileSync(join(bin, 'node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`, { mode: 0o755 }) }
    const { code, out } = await start(bin); expect(code).toBe(0); expect(out).toMatch(/^Subherd can't open a window here/); expect(out.trimEnd()).toMatch(/End of the result\.$/)
  })
  test('without Node the line still ends well, so that Claude Code does not stop before the words about it', async () => { const { code, out } = await start(openers); expect(code).toBe(0); expect(out.trim()).toBe('End of the result.') })

  test('installed from here it does all that the add-on did, and removing takes all of it away', async () => {
    const claude = claudeWithPlugins(mkdtempSync(join(scratch, 'claude-'))), quoted = isWindows ? `"${plugin}"` : `'${plugin.replaceAll("'", "'\\''")}'`, go = isWindows ? typeInPowerShell : type
    expect((await go(`claude plugin marketplace add ${quoted}`, claude.bin)).code).toBe(0); expect((await go('claude plugin install subherd@subherd', claude.bin)).code).toBe(0); expect((await type('claude start-agent', claude.bin)).out).toContain('[[plan]]')
    for (const line of ['claude plugin uninstall subherd@subherd', 'claude plugin marketplace remove subherd']) { expect(read(plugin, 'README.md')).toContain(line); expect((await type(line, claude.bin)).code).toBe(0) }
    expect(claude.state()).toEqual({ sources: {}, plugins: [] })
  })
})

describe('the hooks for notes', { timeout: 120_000 }, () => {
  const fake = new FakeClaude(), { hooks } = json(here, 'hooks', 'hooks.json'), file = join(plugin, 'app', 'note.js'), withNode = join(scratch, 'only node'), without = join(scratch, 'no node')
  const command = hooks.PostToolUseFailure[0].hooks[0].command as string
  const failed = (id: string) => [says(id, { tool: 'Bash', input: { command: 'make' } }), { type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: `t-${id}`, is_error: true }] } }]
  beforeAll(() => {
    for (const folder of [withNode, without]) mkdirSync(folder)
    if (isWindows) copyFileSync(process.execPath, join(withNode, 'node.exe')); else writeFileSync(join(withNode, 'node'), `#!${SHELLS[0]![1]}\nexec '${process.execPath}' "$@"\n`, { mode: 0o755 })
    fake.add(fake.log('a1'), user('go'), ...failed('1'), ...failed('2'))
  })
  afterAll(() => fake.remove())
  beforeEach(() => rmSync(fake.dataDir, { recursive: true, force: true }))
  const base = () => ({ session_id: 's1', transcript_path: fake.mainLog, agent_id: 'a1', agent_type: 'qa' })
  const starts = () => JSON.stringify({ ...base(), hook_event_name: 'SubagentStart' }), fails = () => JSON.stringify({ ...base(), hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'make' }, tool_use_id: 't-3', is_interrupt: false })
  /** Without PATHEXT, Windows doesn't take `node` for node.exe. Without LOCALAPPDATA, PowerShell looks through all of its modules each time, for half a minute. */
  const env = (path: string) => ({ ...(isWindows ? { SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT, LOCALAPPDATA: scratch } : {}), PATH: path, HOME: scratch, USERPROFILE: scratch, CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: fake.dataDir }) as NodeJS.ProcessEnv
  const told = (out: string) => (JSON.parse(out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext

  test('the steps come without Node, and beside them one program runs for a start, for a failure and after the calls', () => {
    const program = { type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/app/note.js"; exit 0', timeout: 5 }
    expect(hooks).toEqual({ SubagentStart: [{ hooks: [{ type: 'command', command: 'cat "${CLAUDE_PLUGIN_ROOT}/hooks/checklist.json"', timeout: 5 }, program] }], PostToolBatch: [{ hooks: [program] }], PostToolUseFailure: [{ hooks: [program] }] })
  })
  describe.each(SHELLS)('in %s', (_, shell, args) => {
    /** Claude Code puts the folder in as text. */
    const hook = (input: string, path: string) => { const { stdout, stderr, status } = spawnSync(shell, args(command.replaceAll('${CLAUDE_PLUGIN_ROOT}', isWindows ? plugin.replaceAll('\\', '/') : plugin)), { input, encoding: 'utf8', cwd: scratch, env: env(path) }); return { stdout, stderr, status } }
    test('it announces, and gives the note once', () => {
      const start = hook(starts(), withNode); expect([start.stderr, start.status]).toEqual(['', 0]); expect(told(start.stdout)).toBe(ANNOUNCEMENT)
      const note = hook(fails(), withNode); expect([note.stderr, note.status]).toEqual(['', 0]); expect(told(note.stdout)).toBe(FAILING_NOTE); expect(hook(fails(), withNode)).toEqual({ stdout: '', stderr: '', status: 0 })
    })
    test('it stops an agent over the limit after any call, and nobody in the main session', () => {
      mkdirSync(fake.dataDir); writeFileSync(join(fake.dataDir, 'settings.json'), '{"tokenLimit":1,"stopAtLimit":true}'); const ok = { ...base(), hook_event_name: 'PostToolBatch', tool_calls: [{ tool_name: 'Bash', tool_input: {}, tool_use_id: 't-2', tool_response: 'no' }] }
      expect(JSON.parse(hook(JSON.stringify(ok), withNode).stdout)).toEqual({ continue: false, stopReason: stopReason(20, 1) }); expect(hook(JSON.stringify({ ...ok, agent_id: undefined }), withNode)).toEqual({ stdout: '', stderr: '', status: 0 })
    })
    test('without Node nothing is said and nothing is stopped', () => { for (const input of [starts(), fails()]) expect(hook(input, without)).toMatchObject({ stdout: '', status: 0 }); expect(existsSync(fake.dataDir)).toBe(false) })
  })

  const start = (input: string, more: string[] = []) => { const { stdout, stderr, status } = spawnSync(process.execPath, [...more, file], { input, encoding: 'utf8', env: env(without) }); return { stdout, stderr, status } }
  test.each(['', '{ broken', 'null', '[]', '{"hook_event_name":"SubagentStart"}', '\u0000'])('given %j it ends well and says nothing', (input) => { expect(start(input)).toEqual({ stdout: '', stderr: '', status: 0 }) })
  test('also when something breaks that nobody thought of', () => {
    const breaks = `data:text/javascript,setTimeout(()=>{throw new Error('SECRET')},0);Promise.reject(new Error('SECRET'))`
    const { stdout, stderr, status } = start('', ['--import', `data:text/javascript,process.once('newListener',(name)=>{if(name==='uncaughtException')import(${JSON.stringify(breaks)})})`]); expect([stdout, stderr, status]).toEqual(['', '', 0])
  })
  test('when its input never ends it stops by itself, before Claude Code would stop it', async () => {
    const began = Date.now(), child = spawn(process.execPath, [file], { env: env(without), stdio: ['pipe', 'pipe', 'pipe'] }); let said = ''; for (const out of [child.stdout, child.stderr]) out.on('data', (d) => { said += d })
    const code = await new Promise((done) => { child.on('exit', done) }); expect([code, said]).toEqual([0, '']); expect(Date.now() - began).toBeGreaterThan(2_500); expect(Date.now() - began).toBeLessThan(4_900)
  })
  test.skipIf(!canPipe)('a named pipe in place of the settings, which nobody writes to, is not waited for', () => {
    mkdirSync(fake.dataDir); makePipe(join(fake.dataDir, 'settings.json'))
    for (const input of [starts(), fails()]) { const began = Date.now(), { stdout, status } = spawnSync(process.execPath, [file], { input, encoding: 'utf8', env: env(without), timeout: 6_000, killSignal: 'SIGKILL' }); expect([stdout, status]).toEqual(['', 0]); expect(Date.now() - began).toBeLessThan(2_500) }
  })
  test('the note is there also when the clean-up after it never ends', () => {
    const slow = `data:text/javascript,import files from 'node:fs/promises';import { syncBuiltinESMExports } from 'node:module';files.rm=()=>new Promise(()=>{});syncBuiltinESMExports()`, old = join(fake.dataDir, 'notes', '0123456789abcdef-old.json')
    mkdirSync(join(old, '..'), { recursive: true }); writeFileSync(old, '{"version":1,"at":1}'); const began = Date.now(), note = start(fails(), ['--import', slow]); expect(told(note.stdout)).toBe(FAILING_NOTE); expect([note.stderr, note.status]).toEqual(['', 0]); expect(Date.now() - began).toBeGreaterThan(2_500); expect(existsSync(old)).toBe(true)
  })
  test('old records are gone after a note', () => {
    const old = join(fake.dataDir, 'notes', '0123456789abcdef-old.json'); mkdirSync(join(old, '..'), { recursive: true }); writeFileSync(old, '{"version":1,"at":1}'); expect(told(start(fails()).stdout)).toBe(FAILING_NOTE); expect(existsSync(old)).toBe(false)
  })
  test('it is small, because it starts so often', () => { expect(statSync(file).size).toBeLessThan(40_000) })
  test('it is quick with a log of 5 MB', () => {
    const rows = Array.from({ length: 2_000 }, (_, i) => [says(`r${i}`, { tool: 'Read', input: { file_path: `/${i}.ts` } }), { type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: `t-r${i}`, content: 'x'.repeat(2_080) }] } }]).flat()
    fake.add(fake.log('big'), user('go'), ...failed('1'), ...rows, ...failed('2')); const { size } = statSync(fake.log('big')); expect(size).toBeGreaterThan(5_000_000); expect(size, 'all of it is read').toBeLessThan(5 * 1024 * 1024)
    const input = JSON.stringify({ ...JSON.parse(fails()), agent_id: 'big' }), began = Date.now(), { stdout } = start(input); expect(Date.now() - began).toBeLessThan(2_000); expect(told(stdout)).toBe(FAILING_NOTE)
  })
})
