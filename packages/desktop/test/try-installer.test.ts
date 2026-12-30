// How an installer is tried, with made-up folders and without installing anything: `ask` stands for the programs of the system.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { installerIn, SYSTEMS, tryInstaller } from '../../../scripts/try-installer.mjs'

const { linux: { executableName }, deb: { packageName } } = JSON.parse(readFileSync(join(import.meta.dirname, '../electron-builder.json'), 'utf8'))
let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'installer-')) })
afterEach(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))
const put = (...way: string[]) => { const file = join(home, ...way); mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, ''); return file }

const NAMES = ['mac-arm64.dmg', 'mac-x64.dmg', 'windows-x64.exe', 'linux-amd64.deb'].map((end) => `Subherd-1.0.0-beta.1-${end}`)
test('each computer tries the installer that is made for it', () => {
  const of = (platform: string, arch: string) => installerIn([...NAMES, 'SHA256SUMS'], platform, arch)
  expect([of('darwin', 'arm64'), of('darwin', 'x64'), of('win32', 'x64'), of('linux', 'x64')]).toEqual(NAMES)
  expect(() => of('linux', 'arm64')).toThrow('There is no installer for linux on arm64.'); expect(() => installerIn([], 'linux', 'x64')).toThrow('One installer'); expect(() => installerIn([NAMES[3]!, 'Subherd-2.0.0-linux-amd64.deb'], 'linux', 'x64')).toThrow('One installer')
})

/** Notes every program, and does what it is told for some of them. */
const programs = (work: Record<string, (args: string[]) => string | void> = {}) => {
  const ran: string[][] = []
  return { ran, ask: async (program: string, args: string[]) => { ran.push([program, ...args]); const key = Object.keys(work).find((words) => [program, ...args].join(' ').includes(words)); return (key && work[key]!(args)) || '' } }
}
/** A system on which everything goes well, with something else for the parts named. */
const system = (more: object = {}) => { const did: string[] = []; return { did, system: { install: async () => { did.push('install'); return { app: 'the app', program: 'the program' } }, start: ['with-screen'], remove: async () => { did.push('remove') }, left: async () => [] as string[], ...more } } }
test('it is installed, checked, tried and removed, in this order', async () => {
  const { did, system: s } = system(), node = async (words: string[]) => { did.push(words.join(' ')) }
  await tryInstaller('file', { system: s, node, isSigned: false }); expect(did).toEqual(['install', `${process.execPath} check-package the app --dist`, `with-screen ${process.execPath} try-installed the program`, 'remove'])
  did.length = 0; await tryInstaller('file', { system: s, node, isSigned: true }); expect(did[1]).toBe(`${process.execPath} check-package the app --dist --release`)
})
test('a trial that fails ends with the reason, and the app is removed all the same', async () => {
  const { did, system: s } = system(); await expect(tryInstaller('file', { system: s, node: async () => { throw new Error('broken') }, isSigned: false })).rejects.toThrow('broken'); expect(did).toEqual(['install', 'remove'])
})
test('what the app leaves behind is named, and what was there before is not', async () => {
  let looked = 0; const { system: s } = system({ left: async () => (looked++ ? ['/before', '/new'] : ['/before']) })
  await expect(tryInstaller('file', { system: s, node: async () => {}, isSigned: false })).rejects.toThrow('Left behind: /new')
})

test('Mac: the app comes out of the image into the folder of this user, and the image is let go also when that fails', async () => {
  const { ran, ask } = programs({ ditto: (args) => { mkdirSync(args[1]!, { recursive: true }) } }), mac = SYSTEMS.darwin({ ask, home, env: {} }), app = join(home, 'Applications', 'Subherd.app')
  expect(await mac.install('/x.dmg')).toEqual({ app, program: join(app, 'Contents', 'MacOS', 'Subherd') })
  expect(ran.map((words) => words.slice(0, 2))).toEqual([['/usr/bin/hdiutil', 'attach'], ['/usr/bin/ditto', expect.stringMatching(/Subherd\.app$/)], ['/usr/bin/hdiutil', 'detach']]); expect(ran[0]).toEqual(expect.arrayContaining(['-nobrowse', '-readonly', '/x.dmg']))
  await expect(mac.install('/x.dmg')).rejects.toThrow('There is a Subherd in the Applications folder already.'); await mac.remove(); expect(existsSync(app)).toBe(false)
  const bad = programs({ ditto: () => { throw new Error('full') } }); await expect(SYSTEMS.darwin({ ask: bad.ask, home, env: {} }).install('/x.dmg')).rejects.toThrow('full'); expect(bad.ran.at(-1)!.slice(0, 2)).toEqual(['/usr/bin/hdiutil', 'detach'])
})

const windows = (more: Record<string, (args: string[]) => string | void> = {}) => {
  const env = { LOCALAPPDATA: join(home, 'Local'), APPDATA: join(home, 'Roaming'), USERPROFILE: home, ProgramFiles: join(home, 'Program Files'), 'ProgramFiles(x86)': join(home, 'Program Files (x86)') }, app = join(home, 'Local', 'Programs', 'subherd'), seen: (string | undefined)[] = []
  const { ran, ask } = programs({ 'Start-Process': () => { put('Local', 'Programs', 'subherd', 'Subherd.exe'); put('Local', 'Programs', 'subherd', 'Uninstall Subherd.exe') }, ...more })
  return { app, ran, seen, system: SYSTEMS.win32({ home, env, ask: async (program: string, args: string[], how?: { env?: Record<string, string> }) => { if (how?.env) seen.push(how.env.PROGRAM); return ask(program, args) } }) }
}
test('Windows: it is installed for this user alone', async () => {
  const { app, seen, system: s } = windows(); expect(await s.install('C:\\x y.exe')).toEqual({ app, program: join(app, 'Subherd.exe') }); expect(seen).toEqual(['C:\\x y.exe']); expect(await s.left()).toEqual([app])
})
test('Windows: an app for everybody, one that is nowhere and a copy of the installer are refused', async () => {
  await expect(windows({ 'Start-Process': () => {} }).system.install('x')).rejects.toThrow('The app is not in the folder of this user.')
  await expect(windows({ HKLM: () => 'Subherd 1.0.0\r\n' }).system.install('x')).rejects.toThrow('It is installed for everybody.')
  put('Program Files', 'Subherd', 'x'); await expect(windows().system.install('x')).rejects.toThrow('It is installed for everybody.'); rmSync(join(home, 'Program Files'), { recursive: true })
  put('Local', 'subherd-updater', 'installer.exe'); await expect(windows().system.install('x')).rejects.toThrow('The installer left a copy of itself.')
})
test('Windows: an entry in the list of programs counts as left behind', async () => { const { system: s } = windows({ HKCU: () => 'Subherd 1.0.0\r\n' }); expect(await s.left()).toEqual(['an entry in the list of programs']) })
test('Windows: the uninstaller goes on after it ended, and is waited for', async () => {
  const { app, seen, system: s } = windows(); await s.install('x'); setTimeout(() => rmSync(app, { recursive: true }), 300); await s.remove(); expect(existsSync(app)).toBe(false); expect(seen.at(-1)).toBe(join(app, 'Uninstall Subherd.exe'))
})

test('Linux: the sandbox is limited as on the computers of people, and is not switched off for the trial', async () => {
  const { ran, ask } = programs({ sysctl: () => '1\n' }), linux = SYSTEMS.linux({ ask, home, env: {} }); expect(await linux.install('/tmp/x.deb')).toEqual({ app: '/opt/Subherd', program: `/opt/Subherd/${executableName}` }); await linux.remove(); expect(linux.start).toEqual(['xvfb-run', '-a'])
  expect(ran.map((words) => words.join(' '))).toEqual(['sysctl -n kernel.apparmor_restrict_unprivileged_userns', 'sudo apt-get update', 'sudo apt-get install -y /tmp/x.deb xvfb iproute2', `ls -l /opt/Subherd/chrome-sandbox /etc/apparmor.d/${executableName}`, `sudo apt-get purge -y ${packageName}`])
  await expect(SYSTEMS.linux({ ask: programs({ sysctl: () => '0\n' }).ask, home, env: {} }).install('/tmp/x.deb')).rejects.toThrow('This system does not limit the sandbox')
  expect(await SYSTEMS.linux({ ask: programs({ find: () => '/etc/subherd\n/opt/Subherd\n' }).ask, home, env: {} }).left()).toEqual(['/etc/subherd', '/opt/Subherd'])
})
