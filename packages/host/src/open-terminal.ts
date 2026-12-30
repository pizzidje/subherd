import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { ofWindows } from './shell-words.js'

const STILL_RUNNING = 1_000

/** True when the program ended well, or is still running after a second, as a terminal does. It starts in the home folder, because the current one can be a project with programs of its own. `env` adds names, and `undefined` takes one away. */
export function run(program: string, args: string[], env?: Record<string, string | undefined>): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(program, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: true, cwd: homedir(), env: { ...process.env, ...env } })
    const timer = setTimeout(() => resolve(true), STILL_RUNNING)
    const end = (worked: boolean) => { clearTimeout(timer); resolve(worked) }
    child.on('error', () => end(false))
    child.on('exit', (code) => end(code === 0))
    child.unref()
  })
}

/** Opens a script in the system's terminal. False when no terminal could be opened. */
export async function openTerminal(script: string, platform: NodeJS.Platform = process.platform, open = run): Promise<boolean> {
  if (platform === 'darwin') return open('/usr/bin/open', [script])
  // The path is in no line, because `&` and percent signs mean something there. The first `cmd` doesn't know OPENED_SCRIPT yet when it
  // reads its line, so it leaves the name as it is, and the one in the new window puts the path in, between the quotes.
  if (platform === 'win32') return open(ofWindows('cmd.exe'), ['/d', '/s', '/c', `set "OPENED_SCRIPT=%SCRIPT_TO_OPEN%" & start "" ${ofWindows('cmd.exe')} /d /s /k ""%OPENED_SCRIPT%""`], { SCRIPT_TO_OPEN: script, OPENED_SCRIPT: undefined })
  for (const [program, before] of [['x-terminal-emulator', '-e'], ['gnome-terminal', '--'], ['konsole', '-e'], ['xterm', '-e']] as const) {
    if (await open(program, [before, 'sh', script])) return true
  }
  return false
}
