import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { buildParts } from '../../addon/copy.mjs'
import { FakeClaude, says, user } from '../../engine/test/fake-claude.js'
import { typeAsShown } from '../../host/test/fake-command.js'
import { ask, connectionProblems, filesIn, homes, namesWith, openProblems, otherApps, programsRunning, readConnections, readProcesses, reachesOut, sandboxProblems, withChildren } from '../../../scripts/try-installed.mjs'

// The parts that differ from system to system. All they read here is made up; the whole script needs an installed app.
const made: string[] = []
const folder = () => { const dir = mkdtempSync(join(tmpdir(), 'tried-')); made.push(dir); return dir }
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })

const PS = `    1     0 /sbin/launchd
  210   209 /Applications/Subherd.app/Contents/MacOS/Subherd --remote-debugging-port=0
  211   210 /Applications/Subherd.app/Contents/Frameworks/Subherd Helper.app/Contents/MacOS/Subherd Helper --type=gpu-process
 1217   211 deeper
  300     1 something else
`
test('processes are read as each system lists them', () => {
  expect(readProcesses(PS, 'darwin')).toContainEqual({ pid: 210, parent: 209, command: '/Applications/Subherd.app/Contents/MacOS/Subherd --remote-debugging-port=0' })
  expect(readProcesses(PS, 'linux')).toHaveLength(5)
  expect(readProcesses('[{"ProcessId":4,"ParentProcessId":0,"CommandLine":null},{"ProcessId":8,"ParentProcessId":4,"CommandLine":"\\"C:\\\\a b\\\\Subherd.exe\\" --type=renderer"}]', 'win32')).toEqual([{ pid: 4, parent: 0, command: '' }, { pid: 8, parent: 4, command: '"C:\\a b\\Subherd.exe" --type=renderer' }])
})
test('an app is itself, its children and theirs', () => {
  expect(withChildren(readProcesses(PS, 'darwin'), 210).map((p) => p.pid).sort((a, b) => a - b)).toEqual([210, 211, 1217]); expect(withChildren(readProcesses(PS, 'darwin'), 999)).toEqual([])
  // Windows gives the number of a program that ended to a new one, which can make a circle.
  expect(withChildren([{ pid: 1, parent: 2, command: '' }, { pid: 2, parent: 1, command: '' }], 1)).toHaveLength(2)
})

const LSOF = 'p210\nf34\nPTCP\nn127.0.0.1:51918\nTST=LISTEN\nf67\nPTCP\nn127.0.0.1:51918->127.0.0.1:51919\np211\nf5\nPTCP\nn192.168.1.5:50000->203.0.113.9:443\n'
const SS = `tcp   LISTEN 0      10         127.0.0.1:9222       0.0.0.0:*     users:(("subherd-desktop",pid=210,fd=34))
tcp   ESTAB  0      0        192.168.1.5:50000   203.0.113.9:443   users:(("subherd-desktop",pid=211,fd=5),("subherd-desktop",pid=212,fd=5))
udp   UNCONN 0      0            0.0.0.0:5353        0.0.0.0:*     users:(("other",pid=9,fd=1))
tcp   LISTEN 0      10             [::1]:9222          [::]:*
`
const WINDOWS = '[{"OwningProcess":210,"LocalAddress":"127.0.0.1","LocalPort":9222,"RemoteAddress":"0.0.0.0","RemotePort":0},{"OwningProcess":211,"LocalAddress":"192.168.1.5","LocalPort":50000,"RemoteAddress":"203.0.113.9","RemotePort":443},{"OwningProcess":212,"LocalAddress":"::","LocalPort":5353}]'
test('connections are read as each system lists them', () => {
  expect(readConnections(LSOF, 'darwin')).toEqual([{ pid: 210, from: '127.0.0.1:51918', to: '' }, { pid: 210, from: '127.0.0.1:51918', to: '127.0.0.1:51919' }, { pid: 211, from: '192.168.1.5:50000', to: '203.0.113.9:443' }])
  expect(readConnections(SS, 'linux')).toEqual([{ pid: 210, from: '127.0.0.1:9222', to: '' }, { pid: 211, from: '192.168.1.5:50000', to: '203.0.113.9:443' }, { pid: 212, from: '192.168.1.5:50000', to: '203.0.113.9:443' }, { pid: 9, from: '0.0.0.0:5353', to: '' }])
  expect(readConnections(WINDOWS, 'win32')).toEqual([{ pid: 210, from: '127.0.0.1:9222', to: '' }, { pid: 211, from: '192.168.1.5:50000', to: '203.0.113.9:443' }, { pid: 212, from: '[::]:5353', to: '' }])
  for (const system of ['darwin', 'linux', 'win32']) expect(readConnections('', system)).toEqual([])
  expect(readConnections('{"OwningProcess":1,"LocalAddress":"127.0.0.1","LocalPort":1}', 'win32')).toHaveLength(1) // PowerShell makes no list of one
})
test('only what stays inside the computer is no way out', () => {
  for (const [from, to] of [['127.0.0.1:1', ''], ['127.0.0.1:1', '127.0.0.1:2'], ['[::1]:1', '[::1]:2'], ['127.0.0.53:1', '']]) expect(reachesOut({ pid: 1, from: from!, to: to! }), from).toBe(false)
  for (const [from, to] of [['*:5353', ''], ['0.0.0.0:1', ''], ['[::]:1', ''], ['192.168.1.5:1', '203.0.113.9:443'], ['127.0.0.1:1', '203.0.113.9:443'], ['1.127.0.0:1', '']]) expect(reachesOut({ pid: 1, from: from!, to: to! }), from).toBe(true)
})

test('no connection counts only when the list can be trusted: it holds the port that is known to be open', () => {
  const known = { pid: 1, from: '127.0.0.1:9222', to: '' }, out = { pid: 1, from: '192.168.1.5:1', to: '203.0.113.9:443' }
  expect(connectionProblems([known], 9222)).toEqual([]); expect(connectionProblems([], 9222)).toEqual(['The list of connections lacks port 9222, which is open, so it proves nothing.']); expect(connectionProblems([{ ...known, from: '127.0.0.1:92220' }], 9222)).toHaveLength(1)
  expect(connectionProblems([known, out], 9222)).toEqual(['192.168.1.5:1 to 203.0.113.9:443']); expect(connectionProblems([{ ...known, from: '*:5' }])).toEqual(['*:5 to anybody']); expect(connectionProblems([])).toEqual([])
})
test('a tool that fails is a failure, and not an empty list', async () => {
  const node = (code: string, ...more: string[]) => ask(process.execPath, ['-e', code, ...more])
  expect(await node('console.log(1)')).toBe('1\n'); await expect(node('process.exit(1)')).rejects.toThrow('ended with 1'); await expect(node('console.error("no permission"); process.exit(2)')).rejects.toThrow('no permission'); await expect(ask(join(folder(), 'none'), [])).rejects.toThrow()
  // lsof ends with 1 when one of the processes has no connection, and then says nothing more.
  const lsof = (code: string) => ask(process.execPath, ['-e', code], { emptyCode: 1 }); expect(await lsof('console.log(2); process.exit(1)')).toBe('2\n'); await expect(lsof('console.error("denied"); process.exit(1)')).rejects.toThrow('denied'); await expect(lsof('process.exit(2)')).rejects.toThrow()
})

test('the sandbox counts as on only when a page runs and nothing turns it off', () => {
  const page = { pid: 2, parent: 1, command: 'x --type=renderer --a' }, status = (seccomp: number, spaces: string) => () => `Name:\tx\nNSpid:\t${spaces}\nSeccomp:\t${seccomp}\n`
  expect(sandboxProblems([page], 'darwin')).toEqual([]); expect(sandboxProblems([], 'win32')).toEqual(['No page is running.'])
  expect(sandboxProblems([page, { pid: 1, parent: 0, command: 'x --no-sandbox' }], 'win32')).toEqual(['Process 1 runs with --no-sandbox.'])
  expect(sandboxProblems([page], 'linux', status(2, '200\t1'))).toEqual([]); expect(sandboxProblems([page], 'linux', status(0, '200\t1'))).toEqual(['The page in process 2 is not limited in what it may ask of the system.']); expect(sandboxProblems([page], 'linux', status(2, '200'))).toEqual(['The page in process 2 sees the other programs of the computer.'])
})

test('a folder is compared by the names and the content of all its files', () => {
  const dir = folder(); mkdirSync(join(dir, 'a')); writeFileSync(join(dir, 'a', 'b'), 'one'); const before = filesIn(dir); expect(Object.keys(before)).toEqual(['a/b']); expect(filesIn(dir)).toEqual(before)
  writeFileSync(join(dir, 'a', 'b'), 'two'); expect(filesIn(dir)).not.toEqual(before); expect(filesIn(join(dir, 'none'))).toEqual({})
})
test('what an app leaves elsewhere is found by its name, two folders deep, without looking into anything', () => {
  const dir = folder(); mkdirSync(join(dir, 'Preferences', 'x', 'deep'), { recursive: true }); for (const file of ['Preferences/io.github.x.SubHerd.plist', 'Preferences/other.plist', 'Preferences/x/deep/subherd']) writeFileSync(join(dir, file), '')
  mkdirSync(join(dir, 'subherd-updater')); expect(namesWith('subherd', [dir, join(dir, 'none')])).toEqual([join(dir, 'Preferences', 'io.github.x.SubHerd.plist'), join(dir, 'subherd-updater')])
})

test('the home folder that macOS writes to is looked at too when HOME names another one', () => { expect(homes()).toContain(homedir()); expect(homes()).toContain(userInfo().homedir); expect(new Set(homes()).size).toBe(homes().length) })

test('/subherd:open works only with all of its program', async () => {
  const fake = new FakeClaude(), dir = folder(), addon = join(dir, "José's $add-on"), bin = join(dir, 'bin'); mkdirSync(bin); await buildParts(addon)
  try {
    fake.meta('a1', { agentType: 'my-agent' }); fake.add(fake.log('a1'), user('go'), says('m1', { output: 50 }))
    const folders = { CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: fake.dataDir, CLAUDE_CODE_PLUGIN_CACHE_DIR: join(fake.claudeDir, 'plugins') }
    const problems = (agent = 'my-agent') => openProblems(addon, { folders, agent, type: (command) => typeAsShown(command, bin) })
    expect(await problems()).toEqual([]); expect(await problems('nobody')).toEqual(['Its program does not list nobody. It ended with 0.'])
    rmSync(join(addon, 'app', 'start.js')); expect(await problems()).toEqual(['Its program does not list my-agent. It ended with 1.'])
    rmSync(join(addon, 'app', 'open.js')); expect(await problems()).toEqual(['It said: Subherd could not start, because a part of the plugin is missing or damaged.'])
    rmSync(join(addon, 'open.mjs')); expect((await problems())[0]).toContain('ended with 1')
  } finally { fake.remove() }
}, 60_000)

test('another Subherd is one in a folder for apps, or one that runs from another place', () => {
  const dir = folder(), tried = join(dir, 'tried', 'Subherd.app'), program = (app: string) => join(app, 'Contents', 'MacOS', 'Subherd'), all = (...apps: string[]) => ['/bin/zsh', ...apps.map(program), join(tried, 'Contents', 'Frameworks', 'Subherd Helper')]
  expect(otherApps(all(tried), program(tried), [dir])).toEqual([]);
  const other = join(dir, 'Apps & more', 'Subherd.app'); expect(otherApps(all(tried, other), program(tried), [])).toEqual([other])
  mkdirSync(join(dir, 'Subherd.app')); expect(otherApps([], program(tried), [dir, join(dir, 'none')])).toEqual([join(dir, 'Subherd.app')]); expect(otherApps([], program(join(dir, 'Subherd.app')), [dir])).toEqual([])
})

test.runIf(process.platform === 'darwin')('the tried app is not taken for another one when its folder has accents', async () => {
  const app = join(folder(), "José María's $apps & co", 'Subherd.app'), program = join(app, 'Contents', 'MacOS', 'Subherd'); mkdirSync(join(program, '..'), { recursive: true }); symlinkSync(process.execPath, program)
  const child = spawn(program, ['-e', 'console.log(1); setTimeout(() => {}, 60_000)'], { stdio: ['ignore', 'pipe', 'ignore'] })
  try {
    await new Promise((done) => { child.stdout.once('data', done) }); const running = await programsRunning(); expect(running.map((path) => path.normalize())).toContain(program.normalize())
    const ours = (tried: string) => otherApps(running, tried, []).filter((path) => path.includes('apps & co')); expect(ours(program)).toEqual([]); expect(ours(program.normalize('NFD'))).toEqual([]); expect(ours('/x/Subherd.app/Contents/MacOS/Subherd')).toHaveLength(1)
  } finally { child.kill('SIGKILL') }
})

test('without a program, or with one that is not there, it says so and ends with 1', () => {
  const run = (...args: string[]) => { const { status, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, '../../../scripts/try-installed.mjs'), ...args], { encoding: 'utf8' }); return { status, stderr: stderr.trim() } }
  expect(run()).toEqual({ status: 1, stderr: 'Usage: node scripts/try-installed.mjs <program>' }); const none = join(folder(), 'none'); expect(run(none)).toEqual({ status: 1, stderr: `There is no program at ${none}.` })
})
