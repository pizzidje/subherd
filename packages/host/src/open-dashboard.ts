import { createHash } from 'node:crypto'
import type { Stats } from 'node:fs'
import { chmod, lstat, mkdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { APP_ID, APP_NAME, BACKGROUND_VARIABLE, claudeFolders, HOME_VARIABLE, pluginsDirOf, whyRefused, writePrivately } from '@subherd/engine'
import { openTerminal } from './open-terminal.js'
import { escapePercent, forPowerShell, forSh, ofWindows, WAIT } from './shell-words.js'

interface Start { platform: NodeJS.Platform; folders: Record<string, string>; node: string; main: string }

/**
 * What decides which logs and which data the app shows, by the names of its variables. All of them are always said, also those that are
 * not set here: the profile of a new window can set others, and the window would then show something else than this session. In full,
 * because whatever is named from the current folder would be somewhere else in the new window.
 */
function foldersOf(env: NodeJS.ProcessEnv, cwd: string, home: string): Record<string, string> {
  const claudeDir = resolve(cwd, env.CLAUDE_CONFIG_DIR || join(home, '.claude'))
  return { CLAUDE_CONFIG_DIR: claudeDir, [HOME_VARIABLE]: resolve(cwd, env[HOME_VARIABLE] || join(home, `.${APP_ID}`)), CLAUDE_CODE_PLUGIN_CACHE_DIR: resolve(cwd, pluginsDirOf(claudeDir, env, home)) }
}

/** The script for a new window. It holds nothing but paths: no text from a log and no words that somebody typed. */
export function openScript({ platform, folders, node, main }: Start): string {
  const named = Object.entries(folders)
  if (platform === 'win32') return [
    '@echo off', `${ofWindows('chcp.com')} 65001 >nul`,
    // The window would keep the project's folder from being moved or deleted.
    'cd /d "%USERPROFILE%"',
    // Whoever started this may have said that there is no real terminal. In the new window there is one.
    'set "TERM="',
    ...named.map(([name, path]) => `set "${name}=${escapePercent(path)}"`),
    // All on one line, because `cmd` reads its script again after each line, and it may be another one by then.
    `"${escapePercent(node)}" "${escapePercent(main)}" & exit /b`,
  ].map((line) => `${line}\r\n`).join('')
  return `${['#!/bin/sh', 'cd', ...named.map(([name, path]) => `export ${name}=${forSh(path)}`), `${forSh(node)} ${forSh(main)} || { ${WAIT}; exit 1; }`].join('\n')}\n`
}

/** The same for somebody to type. It needs no script, so it works where none can be saved. */
export function typedCommand({ platform, folders, node, main }: Start): string {
  const named = Object.entries(folders)
  if (platform === 'win32') return `${ofWindows('WindowsPowerShell\\v1.0\\powershell.exe')} -NoProfile -Command "${[...named.map(([name, path]) => `Set-Item -LiteralPath Env:${name} -Value (${forPowerShell(path)})`), `& (${forPowerShell(node)}) (${forPowerShell(main)})`].join('; ')}"`
  return [...(named.length ? ['env', ...named.map(([name, path]) => `${name}=${forSh(path)}`)] : []), forSh(node), forSh(main)].join(' ')
}

/** Signs that would end a line, or could change what a terminal shows. On Windows also the double quote, which no quoting there can hold and no file name has. */
const cannotPass = (path: string, platform: NodeJS.Platform) => /[\p{Cc}\u2028\u2029]/u.test(path) || (platform === 'win32' && path.includes('"'))

/** A window would open on another screen than the user's, or on none. */
const hasNoScreen = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform): boolean =>
  Boolean(env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY || env[BACKGROUND_VARIABLE] || (platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY))

interface Options { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; cwd?: string; home?: string; uid?: number; node?: string; main?: string; open?: (script: string) => Promise<boolean> }

/**
 * Opens the terminal app in a window of its own, which belongs to the user and stays when its caller ends. Gives the one sentence to
 * say about it, and when no window can be opened, the command to type on a second line. `main` is the app's first file.
 */
export async function openDashboard({ env = process.env, platform = process.platform, cwd = process.cwd(), home = homedir(), uid = process.getuid?.(), node = process.execPath, main = join(import.meta.dirname, 'main.js'), open = openTerminal }: Options = {}): Promise<string> {
  const start: Start = { platform, node, main, folders: foldersOf(env, cwd, home) }
  const wrong = Object.keys(start.folders).find((name) => cannotPass(start.folders[name]!, platform))
  if (wrong !== undefined || cannotPass(node, platform) || cannotPass(main, platform)) return `${APP_NAME} can't open, because the path ${wrong !== undefined ? `in ${wrong}` : 'of its own files or of Node'} has a sign in it that no command can pass on safely.`
  const refused = whyRefused(start.folders[HOME_VARIABLE]!, [start.folders.CLAUDE_CONFIG_DIR!, start.folders.CLAUDE_CODE_PLUGIN_CACHE_DIR!, ...claudeFolders({}, home)])
  if (refused !== undefined) return refused
  const opened = hasNoScreen(env, platform) ? false : await openWith(start, uid, open).catch(() => false)
  if (opened === true) return `${APP_NAME} opened in a new terminal window.`
  return `${APP_NAME} can't open a window here, ${opened === false ? '' : `because ${opened}, `}so type this in ${platform === 'win32' ? 'PowerShell' : 'a terminal'} on this computer:\n${typedCommand(start)}`
}

/** How somebody else could put another script in the place of the one that a window is about to run. Nothing when nobody could. Windows has no user ID, and keeps others out of a user's folders by itself. */
async function whyNotSafe(dataDir: string, folder: string, uid: number | undefined): Promise<string | undefined> {
  if (uid === undefined) return undefined
  // The user may keep the data folder elsewhere and link to it. The folder in it is the app's own, so a link there is somebody else's.
  const places = [{ path: dataDir, ...await about(stat(dataDir)) }, { path: folder, ...await about(lstat(folder)) }]
  for (const { path, isFolder, owner, mode } of places) {
    if (!isFolder) return `${path} is a link and not a folder`
    if (owner !== uid) return `the folder ${path} belongs to another user`
    if (mode & 0o022) return `others can write to the folder ${path}`
  }
}
const about = async (looking: Promise<Stats>) => { const s = await looking; return { isFolder: s.isDirectory(), owner: s.uid, mode: s.mode } }

/** Not beside the app: that folder is Claude Code's, which replaces it with every update. Gives why not when the folder isn't safe, and false when the window didn't open. */
async function openWith(start: Start, uid: number | undefined, open: (script: string) => Promise<boolean>): Promise<boolean | string> {
  const text = openScript(start), ending = { win32: 'cmd', darwin: 'command' }[start.platform as string] ?? 'sh'
  const dataDir = start.folders[HOME_VARIABLE]!, folder = join(dataDir, 'open')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const unsafe = await whyNotSafe(dataDir, folder, uid)
  if (unsafe !== undefined) return unsafe
  // Named after what is in it, so no call changes a script that an earlier window is still reading.
  const script = join(folder, `${APP_ID}-${createHash('sha256').update(text).digest('hex').slice(0, 12)}.${ending}`)
  await writePrivately(script, text)
  await chmod(script, 0o700)
  return open(script)
}
