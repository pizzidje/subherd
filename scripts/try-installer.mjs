// Tries the installer for this computer as a person would use it: node scripts/try-installer.mjs <folder with the installers>
// It installs the app, compares it with what lies built in packages/desktop/dist and looks into it (check-package.mjs), tries it (try-installed.mjs), removes it and looks for what is left.
// SUMS holds the sums that the job gave which built the installers, and another file than that is not even installed.
// With SIGNED=yes the Mac app has to be signed and checked by Apple. It is meant for GitHub's computers: on Linux it asks for the
// rights of an administrator. On a Mac it stops when there is a Subherd in the Applications folder of this user.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { checkAgainst } from './release/sums.mjs'
import { ask, namesWith } from './try-installed.mjs'

const NAME = 'subherd', ENDS = { 'darwin arm64': 'mac-arm64.dmg', 'darwin x64': 'mac-x64.dmg', 'win32 x64': 'windows-x64.exe', 'linux x64': 'linux-amd64.deb' }

/** The program and the package have names of their own on Linux. */
const settings = () => JSON.parse(readFileSync(join(import.meta.dirname, '../packages/desktop/electron-builder.json'), 'utf8'))

export function installerIn(names, platform, arch) {
  const end = ENDS[`${platform} ${arch}`]
  if (!end) throw new Error(`There is no installer for ${platform} on ${arch}.`)
  const found = names.filter((name) => name.endsWith(`-${end}`))
  if (found.length !== 1) throw new Error(`One installer ending in ${end} should be there, and there are ${found.length}.`)
  return found[0]
}

function mac({ ask, home }) {
  const app = join(home, 'Applications', 'Subherd.app')
  return {
    start: [],
    async install(file) {
      if (existsSync(app)) throw new Error('There is a Subherd in the Applications folder already.')
      const volume = mkdtempSync(join(tmpdir(), 'volume-'))
      try {
        await ask('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', volume, file])
        try { mkdirSync(join(home, 'Applications'), { recursive: true }); await ask('/usr/bin/ditto', [join(volume, 'Subherd.app'), app]) } finally { await ask('/usr/bin/hdiutil', ['detach', volume]) }
      } finally { rmSync(volume, { recursive: true, force: true }) }
      return { app, program: join(app, 'Contents', 'MacOS', 'Subherd') }
    },
    remove: async () => rmSync(app, { recursive: true, force: true }),
    left: async () => namesWith(NAME, [join(home, 'Library'), join(home, 'Applications')]),
  }
}

function windows({ ask, env }) {
  const programs = join(env.LOCALAPPDATA, 'Programs')
  // Windows passes on no result by itself, and an installer goes on in other processes. The path comes in a variable, so no sign in it matters.
  const run = (program) => ask('powershell.exe', ['-NoProfile', '-Command', "$ErrorActionPreference = 'Stop'; $run = Start-Process -FilePath $env:PROGRAM -ArgumentList '/S' -Wait -PassThru; exit $run.ExitCode"], { env: { ...env, PROGRAM: program } })
  // On a new computer this list may not be there at all.
  const isListed = async (key) => /Subherd/.test(await ask('powershell.exe', ['-NoProfile', '-Command', `$ErrorActionPreference = 'Stop'; $list = '${key}:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'; if (Test-Path $list) { Get-ChildItem $list | Get-ItemProperty -ErrorAction SilentlyContinue | Where-Object DisplayName -like 'Subherd*' | ForEach-Object DisplayName }; exit 0`]))
  let app
  return {
    start: [],
    async install(file) {
      await run(file)
      app = existsSync(programs) && readdirSync(programs).map((name) => join(programs, name)).find((folder) => existsSync(join(folder, 'Subherd.exe')))
      if (!app) throw new Error('The app is not in the folder of this user.')
      const forAll = [env.ProgramFiles, env['ProgramFiles(x86)']].filter((folder) => folder && existsSync(folder)).flatMap((folder) => readdirSync(folder)).some((name) => name.toLowerCase().includes(NAME))
      if (forAll || await isListed('HKLM')) throw new Error('It is installed for everybody.')
      if (existsSync(join(env.LOCALAPPDATA, 'subherd-updater'))) throw new Error('The installer left a copy of itself.')
      return { app, program: join(app, 'Subherd.exe') }
    },
    async remove() {
      const uninstaller = app && readdirSync(app).find((name) => /^Uninstall.*\.exe$/i.test(name))
      if (!uninstaller) throw new Error('There is no uninstaller.')
      await run(join(app, uninstaller))
      // It goes on from a copy of itself, so it can end before it is done.
      for (const end = Date.now() + 60_000; existsSync(app); await wait(200)) if (Date.now() > end) throw new Error('The folder of the app is still there after a minute.')
    },
    async left() {
      const places = [env.APPDATA, env.LOCALAPPDATA, programs, join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'), join(env.USERPROFILE, 'Desktop')]
      return [...new Set(namesWith(NAME, places)), ...(await isListed('HKCU') ? ['an entry in the list of programs'] : [])]
    },
  }
}

function linux({ ask, home }) {
  const { linux: { executableName }, deb: { packageName } } = settings()
  return {
    start: ['xvfb-run', '-a'],
    async install(file) {
      // Newer versions of Ubuntu forbid programs their sandbox unless a profile allows it. That is what the .deb brings, so it has to be so here.
      if ((await ask('sysctl', ['-n', 'kernel.apparmor_restrict_unprivileged_userns'])).trim() !== '1') throw new Error('This system does not limit the sandbox as those of people do, so the trial would prove too little.')
      await ask('sudo', ['apt-get', 'update']); await ask('sudo', ['apt-get', 'install', '-y', file, 'xvfb', 'iproute2'])
      await ask('ls', ['-l', '/opt/Subherd/chrome-sandbox', `/etc/apparmor.d/${executableName}`])
      return { app: '/opt/Subherd', program: `/opt/Subherd/${executableName}` }
    },
    remove: async () => { await ask('sudo', ['apt-get', 'purge', '-y', packageName]) },
    // Not every one of these folders is there, and that is an error to `find`.
    left: async () => (await ask('sudo', ['sh', '-c', `find /opt /usr /etc /var/lib "$1/.config" "$1/.cache" "$1/.local" -iname '*${NAME}*' 2>/dev/null || true`, 'find', home])).split('\n').filter(Boolean),
  }
}
/** What to do on each system. `ask` runs a program and gives what it says. */
export const SYSTEMS = { darwin: mac, win32: windows, linux }

/** `node` runs a command in sight of everybody. */
export async function tryInstaller(file, { system, node, isSigned }) {
  const before = await system.left(), { app, program } = await system.install(file)
  try {
    await node([process.execPath, 'check-package', app, '--dist', ...(isSigned ? ['--release'] : [])])
    await node([...system.start, process.execPath, 'try-installed', program])
  } finally { await system.remove() }
  const left = (await system.left()).filter((path) => !before.includes(path))
  if (left.length) throw new Error(`Left behind: ${left.join(', ')}`)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const folder = process.argv[2], { platform, arch, env } = process
  const node = (words) => new Promise((done, fail) => {
    const [program, ...args] = words.map((word) => (['check-package', 'try-installed'].includes(word) ? join(import.meta.dirname, `${word}.mjs`) : word))
    spawn(program, args, { stdio: ['ignore', 'inherit', 'inherit'] }).on('error', fail).on('close', (code) => (code === 0 ? done() : fail(new Error(`It ended with ${code}: ${words.join(' ')}`))))
  })
  try {
    if (!folder || !existsSync(folder)) throw new Error('Usage: node scripts/try-installer.mjs <folder with the installers>')
    const file = resolve(folder, installerIn(readdirSync(folder), platform, arch))
    checkAgainst(file, env.SUMS)
    console.log(`Trying ${file}`)
    await tryInstaller(file, { system: SYSTEMS[platform]({ ask, home: homedir(), env }), node, isSigned: platform === 'darwin' && env.SIGNED === 'yes' })
    console.log('Installed, tried and removed. Nothing is left.')
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
