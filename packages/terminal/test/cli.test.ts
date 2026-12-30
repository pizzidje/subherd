import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { Dashboard, formatTokens, SettingsStore, type Board } from '@subherd/engine'
import { copyAddon } from '../../addon/copy.mjs'
import { FakeClaude, installPlugin, says, user } from '../../engine/test/fake-claude.js'
import { everythingIn } from '../../engine/test/helpers.js'
import { claudeWithPlugins, TROUBLE, type, typeAsShown } from '../../host/test/fake-command.js'
import { cardText, STATUS_WORD } from '../../ui/src/card-text.js'
import { run } from '../src/cli.js'
import { FakeTerminal } from './fake-terminal.js'

const ESC = '\x1b'
let fake: FakeClaude, terminal: FakeTerminal, errors: string, stderr: NodeJS.WriteStream
beforeEach(() => {
  fake = new FakeClaude(); terminal = new FakeTerminal(); errors = ''
  stderr = new Writable({ write(chunk: Buffer, _encoding, done) { errors += chunk.toString(); done() } }) as unknown as NodeJS.WriteStream
  vi.stubEnv('CLAUDE_CONFIG_DIR', fake.claudeDir); vi.stubEnv('SUBHERD_HOME', fake.dataDir); vi.stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', undefined)
  fake.meta('a1', { agentType: 'my-agent', description: 'private title' }); fake.add(fake.log('a1'), user('go'))
  fake.meta('b1', { agentType: 'Explore', isBuiltIn: true }); fake.add(fake.log('b1'), user('go'))
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); fake.remove() })
const BUILT = mkdtempSync(join(tmpdir(), 'built-')), ADDON = join(BUILT, 'addon')
beforeAll(() => copyAddon(BUILT), 60_000)
afterAll(() => rmSync(BUILT, { recursive: true, force: true }))
const start = (args: string[], env: NodeJS.ProcessEnv = { TERM: 'xterm-256color' }, platform: NodeJS.Platform = 'darwin', addon = ADDON) => run(args, { stdin: terminal.stdin, stdout: terminal.stdout, stderr, env, platform }, addon)
const sees = (part: string) => vi.waitFor(() => expect(terminal.text).toContain(part), { timeout: 10_000, interval: 10 })

test('--help lists the options and every key', async () => {
  expect(await start(['--help'])).toBe(0); for (const part of ['--still', '--plain', '--help', 'Arrows', 'Page Up', 'Home', 'Enter', 'Esc', 'Ctrl+C', ...'fudxzoq'].map(String)) expect(terminal.output).toContain(part); expect(errors).toBe(''); expect(terminal.output).not.toContain(ESC)
})
test('--help says how to mark text although clicks are used', async () => { await start(['--help']); expect(terminal.output).toContain('--no-mouse'); expect(terminal.output).toMatch(/^Mouse, on Mac and Linux$/m)
  const words = terminal.output.replace(/\s+/g, ' '); for (const part of ["Fn in Apple's Terminal", 'Shift in many others', 'In VS Code on a Mac, start with --no-mouse']) expect(words).toContain(part); expect(words).not.toMatch(/Option in|iTerm/)
  expect(Math.max(...terminal.output.split('\n').map((l) => l.length))).toBeLessThanOrEqual(100) })
test('an unknown option is named, prints the help and is an error', async () => { expect(await start(['--plain', '--stil'])).toBe(1); expect(errors.split('\n')[0]).toBe('Unknown option: --stil'); expect(errors).toContain('--plain'); expect(terminal.output).toBe('') })
test('--version prints the version alone, also where there is no terminal', async () => {
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')) as { version: string }
  Object.assign(terminal.stdout, { isTTY: false }); expect(await start(['--version'])).toBe(0); expect([terminal.output, errors]).toEqual([`${version}\n`, ''])
})

describe('the add-on', () => {
  const placed = () => existsSync(join(fake.dataDir, 'addon', '.claude-plugin', 'plugin.json'))
  test('"addon" prepares it and prints what to type, with what it costs', async () => {
    expect(await start(['addon'])).toBe(0); expect(errors).toBe(''); expect(placed()).toBe(true)
    expect(terminal.output.split('\n')).toContain(`claude plugin marketplace add '${join(fake.dataDir, 'addon')}' && claude plugin install subherd@subherd`); expect(terminal.output).toContain('about 250 more each time a subagent calls Claude'); expect(terminal.output).not.toContain('npm'); expect(terminal.output).not.toContain(ESC)
  })
  test('"addon --remove" only prints what to type', async () => {
    expect(await start(['addon', '--remove'])).toBe(0); expect(terminal.output.split('\n')).toContain('claude plugin uninstall subherd@subherd; claude plugin marketplace remove subherd'); expect(placed()).toBe(false)
  })
  test('when it cannot be prepared, that is an error in plain words, without a command', async () => {
    mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(join(fake.dataDir, 'addon'), ''); expect(await start(['addon'])).toBe(1); expect(errors).toBe('The add-on could not be prepared. Copying it failed.\n'); expect(terminal.output).toBe('')
  })
  // A link to itself exists, but nobody can read it. Windows lets only some users make links.
  test.skipIf(process.platform === 'win32')('one that is there and cannot be read is the reason, and stays', async () => {
    const manifest = join(fake.dataDir, 'addon', '.claude-plugin', 'plugin.json'); mkdirSync(join(manifest, '..'), { recursive: true }); symlinkSync(manifest, manifest)
    expect(await start(['addon'])).toBe(1); expect(errors).toBe("The add-on could not be prepared. The one that is there is in use, or can't be read.\n"); expect(terminal.output).toBe(''); expect(lstatSync(manifest).isSymbolicLink()).toBe(true)
  })
  test.each([[['addon', '--stil']], [['--remove']], [['--remove', 'addon']], [['--plain', 'addon']], [['addon', '--remove', '--remove']]])('%j prints the help and is an error', async (args) => { expect(await start(args)).toBe(1); expect(errors).toContain('subherd addon'); expect(terminal.output).toBe(''); expect(placed()).toBe(false) })
  test.each([['darwin', 'in a terminal:'], ['win32', 'in PowerShell:']] as const)('on %s it says to type both commands %s', async (platform, where) => {
    for (const args of [['addon'], ['addon', '--remove']]) { terminal = new FakeTerminal(); expect(await start(args, undefined, platform)).toBe(0); expect(terminal.output).toContain(`type this ${where}`) }
  })
  test('"addon --help" shows the help, and is no error', async () => { expect(await start(['addon', '--help'])).toBe(0); expect(terminal.output).toMatch(/^Usage: subherd/m); expect(errors).toBe(''); expect(placed()).toBe(false) })
  // What npm 10 and npm 11 set for what `npx subherd` runs, and what stays set for programs started from there.
  const BY_NPX = (script: string) => ({ npm_lifecycle_event: 'npx', npm_lifecycle_script: script })
  test.each(['subherd', '"subherd"'])('started by npx, as %s, it names the command with npx', async (script) => {
    expect(await start(['addon'], BY_NPX(script))).toBe(0); expect(terminal.output).toContain('To see how to remove it: npx subherd addon --remove\n')
  })
  test.each([['another tool that npx runs', BY_NPX('some-tool')], ['one whose name only begins the same', BY_NPX('"subherd-helper"')], ['a script of a project', { npm_lifecycle_event: 'terminal', npm_lifecycle_script: 'subherd' }], ['nothing from npm', {}]])('started from %s, it names the plain command', async (_name, env) => {
    expect(await start(['addon'], env)).toBe(0); expect(terminal.output).toContain('To see how to remove it: subherd addon --remove\n'); expect(terminal.output).not.toContain('npx')
  })
  // Where each of them puts what it runs, seen with pnpm 9 and 12 and yarn 4. The third, of an older pnpm, and the one of Bun were not tried.
  const PLACES: [string, string][] = [
    ['pnpm dlx', '/x/Library/Caches/pnpm/dlx/afbc3daf25918d5b/my7o8mo1-1tiv/node_modules/.pnpm/subherd@0.1.0/node_modules/subherd/dist/addon'], ['pnpm dlx', 'C:\\x\\AppData\\Local\\pnpm-cache\\dlx\\6ke3qi6u\\1a2be-14bc2\\node_modules\\.pnpm\\subherd@0.1.0\\node_modules\\subherd\\dist\\addon'],
    ['pnpm dlx', '/x/.cache/pnpm/dlx-85007/node_modules/.pnpm/subherd@0.1.0/node_modules/subherd/dist/addon'],
    ['yarn dlx', '/tmp/xfs-c1dc9ea7/dlx-85007/.yarn/cache/subherd-npm-0.1.0-233581c96f-bf0a4d16eb.zip/node_modules/subherd/dist/addon'], ['yarn dlx', 'C:\\Temp\\xfs-c1dc9ea7\\dlx-85007\\node_modules\\subherd\\dist\\addon'],
    ['bunx', '/tmp/bunx-501-subherd@latest/node_modules/subherd/dist/addon'],
  ]
  test.each(PLACES)('started by %s, from %s, the help and an unknown option name the command with it', async (runner, place) => {
    expect(await start(['--help'], {}, 'darwin', place)).toBe(0); expect(terminal.output).toContain(`Usage: ${runner} subherd [options]\n`); expect(terminal.output).toMatch(new RegExp(`^ +${runner} subherd addon --remove +Say`, 'm')); expect(terminal.output).not.toMatch(/(?<!dlx |bunx )subherd (\[|addon)/)
    expect(await start(['--stil'], {}, 'darwin', place)).toBe(1); expect(errors).toContain(`Usage: ${runner} subherd [options]\n`)
  })
  test('the add-on is offered with that command too', async () => {
    const place = join(BUILT, 'pnpm', 'dlx', 'a1', 'b2', 'node_modules', '.pnpm', 'subherd@0.1.0', 'node_modules', 'subherd', 'dist', 'addon'); cpSync(ADDON, place, { recursive: true })
    expect(await start(['addon'], {}, 'darwin', place)).toBe(0); expect(terminal.output).toContain('To see how to remove it: pnpm dlx subherd addon --remove\n')
  })
  test('the help names npx to those who used it, and the plain command to everybody else', async () => {
    await start(['--help'], BY_NPX('"subherd"')); expect(terminal.output).toContain('Usage: npx subherd [options]\n       npx subherd addon  '); expect(terminal.output).toContain('\n       npx subherd addon --remove  ')
    // One that is installed for good, in a folder that only looks a little like the others, and also when pnpm or yarn started the terminal.
    for (const place of ['/x/dlx/node_modules/subherd/dist/addon', '/x/Library/pnpm/global/5/.pnpm/subherd@0.1.0/node_modules/subherd/dist/addon', '/x/my-dlx-1/subherd/dist/addon', '/x/bunx/subherd/dist/addon', '/x/.claude/plugins/cache/subherd/subherd/0.1.0']) {
      terminal = new FakeTerminal(); await start(['--help'], { npm_config_user_agent: 'pnpm/12.31.0 npm/? node/?', npm_command: 'dlx', PROJECT_CWD: '/tmp/xfs-1/dlx-1' }, 'darwin', place); expect(terminal.output, place).toContain('Usage: subherd [options]\n')
    }
  })
  const lines = () => terminal.output.split('\n'), copy = (text: string) => { mkdirSync(join(fake.dataDir, 'addon', '.claude-plugin'), { recursive: true }); writeFileSync(join(fake.dataDir, 'addon', '.claude-plugin', 'plugin.json'), text) }
  test('one that is installed is not offered again: it says how to update and to remove it', async () => {
    installPlugin(fake.claudeDir); expect(await start(['addon'])).toBe(0); expect(errors).toBe('')
    expect(lines()[0]).toBe('The add-on is installed already.'); expect(lines()).toContain('claude plugin update subherd@subherd'); expect(terminal.output).toContain('To see how to remove it: subherd addon --remove\n'); expect(terminal.output).not.toMatch(/marketplace add|plugin install|plugin enable/)
  })
  test('a copy that is there is brought up to date also when it is installed, because it may come from there', async () => {
    installPlugin(fake.claudeDir); copy('{"version":"0.0.1"}'); expect(await start(['addon'])).toBe(0); expect(existsSync(join(fake.dataDir, 'addon', 'open.mjs'))).toBe(true); expect(lines()[0]).toBe('The add-on is installed already.')
  })
  test('a copy that is gone is put back when the add-on is installed, because an update from there could not work without it', async () => {
    installPlugin(fake.claudeDir); expect(await start(['addon'])).toBe(0); expect(placed()).toBe(true); expect(lines()).toContain('claude plugin update subherd@subherd')
  })
  test('when that fails, it says so and still says what to type', async () => {
    installPlugin(fake.claudeDir); mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(join(fake.dataDir, 'addon'), ''); expect(await start(['addon'])).toBe(1); expect(errors).toBe('The add-on could not be prepared. Copying it failed.\n'); expect(lines()[0]).toBe('The add-on is installed already.')
  })
  test('one that is switched off is not offered again either: it says how to switch it on', async () => {
    installPlugin(fake.claudeDir); writeFileSync(join(fake.claudeDir, 'settings.json'), '{"enabledPlugins":{"subherd@subherd":false}}'); expect(await start(['addon'])).toBe(0)
    expect(lines()[0]).toBe('The add-on is installed already, but switched off.'); expect(lines()).toContain('claude plugin enable subherd@subherd'); expect(terminal.output).not.toMatch(/marketplace add|plugin install/)
  })
  test.each(['project', 'local'])('one that is there only for a %s says so, with the command for all projects and the one that removes it there', async (scope) => {
    installPlugin(fake.claudeDir, { scope }); expect(await start(['addon'])).toBe(0); expect(placed()).toBe(true); expect(lines()[0]).toBe('The add-on is installed for some projects only.')
    expect(lines()).toContain(`claude plugin marketplace add '${join(fake.dataDir, 'addon')}' && claude plugin install subherd@subherd`); expect(lines()).toContain(`claude plugin uninstall subherd@subherd --scope ${scope}`); expect(terminal.output).toContain('about 250 more each time a subagent calls Claude')
    terminal = new FakeTerminal(); expect(await start(['addon', '--remove'])).toBe(0); expect(lines()).toContain(`claude plugin uninstall subherd@subherd --scope ${scope}`); expect(lines()).toContain('claude plugin uninstall subherd@subherd; claude plugin marketplace remove subherd')
  })
  test('with one for a project and one for all, each command says for whom it is', async () => {
    mkdirSync(join(fake.claudeDir, 'plugins')); writeFileSync(join(fake.claudeDir, 'plugins', 'installed_plugins.json'), '{"version":2,"plugins":{"subherd@subherd":[{"scope":"project"},{"scope":"user"}]}}')
    expect(await start(['addon', '--remove'])).toBe(0); expect(lines().filter((l) => /:$/.test(l))).toEqual(['To remove the add-on from one project, type this in a terminal, in the folder of that project:', 'To remove the add-on that is installed for all projects, and where it came from, type this in a terminal:'])
  })
  test('one that the organisation installed has no command that removes it', async () => {
    installPlugin(fake.claudeDir, { scope: 'managed' }); expect(await start(['addon', '--remove'])).toBe(0); expect(terminal.output).toBe('Your organisation installed the add-on, so only your organisation can remove it.\n')
    terminal = new FakeTerminal(); expect(await start(['addon'])).toBe(0); expect(lines()[0]).toBe('The add-on is installed already.'); expect(terminal.output).not.toContain('uninstall')
    writeFileSync(join(fake.claudeDir, 'plugins', 'installed_plugins.json'), '{"version":2,"plugins":{"subherd@subherd":[{"scope":"managed"},{"scope":"user"}]}}')
    terminal = new FakeTerminal(); expect(await start(['addon', '--remove'])).toBe(0); expect(terminal.output).toContain('claude plugin uninstall subherd@subherd'); expect(terminal.output).toContain('Your organisation installed the add-on too, and only your organisation can remove that one.')
  })
  test('the records are looked for where the variable of Claude Code says', async () => { installPlugin(fake.root, { folder: 'elsewhere' }); vi.stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', join(fake.root, 'elsewhere')); expect(await start(['addon'])).toBe(0); expect(lines()[0]).toBe('The add-on is installed already.') })
  test('--help names both', async () => { await start(['--help']); expect(terminal.output).toMatch(/subherd addon +\S/); expect(terminal.output).toMatch(/subherd addon --remove +\S/) })
})

describe('the notes for agents', () => {
  const ON = 'Notes for agents are on.\n', OFF = 'Notes for agents are off.\n', file = () => join(fake.dataDir, 'settings.json')
  const says = async (...args: string[]) => { terminal = new FakeTerminal(); expect(await start(['notes', ...args])).toBe(0); expect(errors).toBe(''); return terminal.output }
  test('"notes" says which it is, and writes nothing', async () => { expect(await says()).toBe(ON); expect(existsSync(fake.dataDir)).toBe(false) })
  test('"notes off" and "notes on" change it, and nothing else', async () => {
    await new SettingsStore(fake.dataDir).change({ tokenLimit: 5 }); expect([await says('off'), await says(), await says('off')]).toEqual([OFF, OFF, OFF]); expect(JSON.parse(readFileSync(file(), 'utf8'))).toMatchObject({ agentNotes: false, tokenLimit: 5 })
    expect([await says('on'), await says()]).toEqual([ON, ON]); expect(await new SettingsStore(fake.dataDir).load()).toMatchObject({ agentNotes: true, tokenLimit: 5 })
  })
  test('settings that cannot be read mean off, as for the hooks', async () => { mkdirSync(fake.dataDir); writeFileSync(file(), '{ broken'); expect(await says()).toBe(OFF); expect(readFileSync(file(), 'utf8')).toBe('{ broken') })
  test.each(['on', 'off'])('when "notes %s" cannot be saved, one sentence says so', async (which) => {
    writeFileSync(fake.dataDir, ''); expect(await start(['notes', which])).toBe(1); expect(errors).toBe("The setting could not be saved. Its file is in use, or can't be written.\n"); expect(terminal.output).toBe('')
  })
  test.each([[['notes', 'maybe'], 'maybe'], [['notes', 'on', 'off'], 'notes on off'], [['notes', '--help'], 'notes --help'], [['on'], 'on'], [['--plain', 'notes'], '--plain notes']])('%j is an error', async (args, named) => {
    expect(await start(args)).toBe(1); expect(errors.split('\n')[0]).toBe(`Unknown option: ${named}`); expect(errors).toContain('subherd notes'); expect(terminal.output).toBe(''); expect(existsSync(fake.dataDir)).toBe(false)
  })
  test('--help names all three', async () => { await start(['--help']); for (const line of ['notes', 'notes on', 'notes off']) expect(terminal.output).toMatch(new RegExp(`subherd ${line} {2,}\\S`)) })
})

describe("Claude Code's own folder as the data folder", () => {
  const SENTENCE = "Subherd can't start, because its data folder is Claude Code's own folder, or is in it or around it: set SUBHERD_HOME to another folder.\n"
  test.each([['the dashboard', []], ['the plain list', ['--plain']], ['the add-on', ['addon']], ['the notes', ['notes']], ['switching them on', ['notes', 'on']], ['switching them off', ['notes', 'off']]])('%s says why it does not start, and writes nothing', async (_, args) => {
    writeFileSync(join(fake.claudeDir, 'settings.json'), '{"env":{"KEY":"made up"}}'); const before = everythingIn(fake.root)
    for (const folder of [fake.claudeDir, join(fake.claudeDir, 'x'), fake.root]) { errors = ''; vi.stubEnv('SUBHERD_HOME', folder); expect(await start(args)).toBe(1); expect(errors).toBe(SENTENCE); expect(terminal.output).toBe('') }
    expect(everythingIn(fake.root)).toEqual(before)
  })
  test('the help, the version and how to remove the add-on are there all the same', async () => { vi.stubEnv('SUBHERD_HOME', fake.claudeDir); for (const args of [['--help'], ['--version'], ['addon', '--remove']]) expect(await start(args)).toBe(0); expect(errors).toBe('') })
})
describe('the list as plain text', () => {
  test.each([['--plain', ['--plain'], {}, true], ['a terminal without commands', [], { TERM: 'dumb' }, true], ['a pipe', [], {}, false]] as const)('for %s', async (_name, args, env, isTTY) => {
    Object.assign(terminal.stdout, { isTTY }); expect(await start([...args], env)).toBe(0)
    expect(terminal.output).toMatch(/my-agent +Working/); expect(terminal.output).toContain('Explore'); expect(terminal.output).not.toContain(ESC); expect(terminal.output).not.toContain('private'); expect(terminal.raw).toEqual([]); expect(terminal.output.endsWith('\n')).toBe(true)
  })
  test('a run with two rounds has the same words and numbers as its card', async () => {
    const at = Date.now(); fake.meta('c1', { agentType: 'two-rounds' }); fake.add(fake.log('c1'), user('go', at - 10_000), says('m1', { output: 50_000, at: at - 9_000 }), says('h1', { tool: 'SubagentHandback', input: { message: 'Done' }, at: at - 8_000 }), user('and now the rest', at - 7_000), says('m2', { output: 3_000, at: at - 6_000 }), says('h2', { tool: 'SubagentHandback', input: { message: 'Done again' }, at: at - 5_000 }))
    await start(['--plain']); const line = terminal.output.split('\n').find((l) => l.includes('two-rounds'))!
    let board: Board | undefined; const dashboard = new Dashboard(); dashboard.onBoard((b) => { board = b }); await dashboard.start(); await dashboard.stop(); const card = board!.projects[0]!.finished.find((c) => c.id === 'c1')!, { tokens, time } = cardText(card, at)
    expect([card.rounds, tokens]).toEqual([2, '3k']); expect(formatTokens(card.tokens)).toBe('53k')
    expect(line.trim().split(/ {2,}/)).toEqual(['two-rounds', STATUS_WORD[card.status], `${card.progress}%`, `${card.toolCalls} calls`, tokens, time])
  })
  test('when no keys can come in', async () => { Object.assign(terminal.stdin, { isTTY: false }); expect(await start([])).toBe(0); expect(terminal.output).toContain('my-agent') })
  test('leaves out built-in agents that are hidden', async () => { await new SettingsStore(fake.dataDir).change({ hideBuiltIn: true }); await start(['--plain']); expect(terminal.output).toContain('my-agent'); expect(terminal.output).not.toContain('Explore') })
  test('says so when all of them are hidden', async () => {
    await new SettingsStore(fake.dataDir).change({ hideBuiltIn: true }); const words = 'Only hidden built-in agents in the last 24 hours.'; fake.meta('a1', { agentType: 'my-agent', isBuiltIn: true }); await start(['--plain']); expect(terminal.output).toBe(`${words}\n`)
    rmSync(fake.claudeDir, { recursive: true }); terminal = new FakeTerminal(); await start(['--plain']); expect(terminal.output).toBe('No subagents in the last 24 hours.\n')
  })
})

test('the offer in the app names the command the way it was started', async () => {
  for (const [env, offer] of [[{ npm_lifecycle_event: 'npx', npm_lifecycle_script: '"subherd"' }, 'call to Claude: npx subherd addon'], [{}, 'call to Claude: subherd addon']] as const) {
    terminal = new FakeTerminal(); const done = start([], { TERM: 'xterm-256color', ...env }); await sees(offer); terminal.press('q'); expect(await done).toBe(0)
  }
}, 20_000)

test('the app runs until q', async () => { const done = start([]); await sees('my-agent'); terminal.press('q'); expect(await done).toBe(0); expect(errors).toBe('') }, 20_000)
test('clicks work, unless --no-mouse is given', async () => {
  const done = start([]); await sees('my-agent'); expect(terminal.reportsClicks).toBe(true); terminal.click('my-agent'); await sees('Esc back'); terminal.click('q quit'); expect(await done).toBe(0); await vi.waitFor(() => expect(terminal.reportsClicks).toBe(false))
  terminal = new FakeTerminal(); const other = start(['--no-mouse']); await sees('my-agent'); expect(terminal.reportsClicks).toBe(false); terminal.press('q'); expect(await other).toBe(0); expect(terminal.output).not.toContain('?1000')
}, 20_000)
test('on Windows no clicks are asked for, and nothing promises them', async () => {
  const done = start([], undefined, 'win32'); await sees('Enter details'); expect(terminal.text).not.toContain('click'); terminal.click('my-agent'); terminal.press('f'); await sees('Nothing to improve'); terminal.press('q'); expect(await done).toBe(0); expect(terminal.output).not.toMatch(/\?100[06]/)
}, 20_000)
test('only with --still nothing moves', async () => {
  /** How many different mascots are seen in some seconds. The name beside them never changes. */
  const pictures = async (args: string[]) => {
    terminal = new FakeTerminal(); const done = start(args), seen = new Set<string>(); await sees('my-agent')
    for (let i = 0; i < 25; i++) { seen.add(terminal.lines.find((l) => l.includes('my-agent'))!); await new Promise((r) => setTimeout(r, 100)) }
    terminal.press('q'); await done; return seen.size
  }
  expect(await pictures([])).toBe(2); expect(await pictures(['--still'])).toBe(1)
}, 40_000)
test('an unexpected error ends with a plain sentence, without the text of the error', async () => {
  vi.spyOn(Dashboard.prototype, 'start').mockRejectedValue(new Error('secret from a log')); expect(await start([])).toBe(1); expect(errors).toBe('Something went wrong, so the dashboard had to stop.\n'); expect(terminal.output.endsWith('\x1b[?1006l\x1b[?1000l\x1b[?2004l\x1b[?25h\x1b[?1049l')).toBe(true); expect(terminal.output).not.toContain('secret')
})

test('a reader that has gone away is no crash', async () => {
  const closed = new PassThrough(); Object.assign(closed, { isTTY: false }); closed.destroy()
  expect(await run(['--plain'], { stdin: terminal.stdin, stdout: closed as unknown as NodeJS.WriteStream, stderr, env: {}, platform: 'linux' }, ADDON)).toBe(0); expect(errors).toBe('')
  // Node reports it once more as an event, which ends the process when nobody listens.
  expect(closed.listenerCount('error')).toBeGreaterThan(0)
})

describe('the built file', () => {
  const place = new FakeClaude(), file = join(place.root, 'somewhere', 'main.js')
  beforeAll(() => {
    execFileSync(process.execPath, [join(import.meta.dirname, '../build.mjs')], { stdio: 'pipe' })
    for (const built of ['main.js', 'start.js']) cpSync(join(import.meta.dirname, '../dist', built), join(file, '..', built))
    writeFileSync(join(file, '../package.json'), '{"type":"module"}')
  }, 60_000)
  afterAll(() => place.remove())
  const built = (...args: string[]) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', cwd: place.root, env: { ...process.env, CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: fake.dataDir } })
  test('works alone in another folder, and ends by itself', () => {
    const { stdout, stderr, status } = built(); expect(stdout).toMatch(/my-agent +Working/); expect([stderr, status]).toEqual(['', 0])
    expect(built('--nope')).toMatchObject({ status: 1, stdout: '' })
  }, 30_000)
  test('prints no text from an error that nobody caught', () => {
    // Throws as soon as the app listens for such errors.
    const crash = `data:text/javascript,process.on('newListener',(name)=>{if(name==='uncaughtException')setImmediate(()=>{throw new Error('secret')})})`
    const { stdout, stderr, status } = spawnSync(process.execPath, ['--import', crash, file, '--plain'], { encoding: 'utf8', env: { ...process.env, CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: fake.dataDir } })
    expect([stderr, status]).toEqual(['Something went wrong, so the dashboard had to stop.\n', 1]); expect(stdout).not.toContain('secret')
  }, 30_000)
  test('has the add-on beside it, which can be installed, used and removed with what is printed, also with odd signs in the name of the data folder', async () => {
    cpSync(join(import.meta.dirname, '../dist/addon'), join(file, '../addon'), { recursive: true }); const data = join(fake.root, TROUBLE), claude = claudeWithPlugins(fake.root)
    const shown = (...args: string[]) => { const { stdout, status } = spawnSync(process.execPath, [file, 'addon', ...args], { encoding: 'utf8', env: { ...process.env, SUBHERD_HOME: data } }); expect(status).toBe(0); return stdout.split('\n').filter((l) => l.startsWith('claude ')).join('\n') }
    expect((await typeAsShown(shown(), claude.bin)).code).toBe(0); expect(claude.state()).toEqual({ sources: { subherd: join(data, 'addon') }, plugins: ['subherd@subherd'] }); expect((await type('claude start-agent', claude.bin)).out).toContain('[[plan]]')
    expect((await typeAsShown(shown('--remove'), claude.bin)).code).toBe(0); expect(claude.state()).toEqual({ sources: {}, plugins: [] })
  }, 60_000)
  test('starts with the line that lets it run as a command', () => expect(readFileSync(file, 'utf8')).toMatch(/^#!\/usr\/bin\/env node\n/))
})
