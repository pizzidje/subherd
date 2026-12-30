import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { APP_ID, LockTaken, readOrdinary, whenFree, withLock, writePrivately } from '@subherd/engine'
import type { AddonCommands } from './protocol.js'
import { forSh } from './shell-words.js'

/** Folders and one file. `app` is the terminal app, which `open.mjs` opens for `/subherd:open`. */
const PARTS = ['.claude-plugin', 'app', 'hooks', 'open.mjs', 'skills']
/** Goes first and comes back last, so it is only there when all other files are of its version. */
const MANIFEST = join('.claude-plugin', 'plugin.json')
/** Where the add-on is placed, and installed from. */
const placeIn = (dataDir: string) => join(dataDir, 'addon')

async function versionIn(folder: string): Promise<string | undefined> {
  const { version } = JSON.parse((await whenFree(() => readOrdinary(join(folder, MANIFEST)))).toString()) as { version?: unknown }
  return typeof version === 'string' && /^\d+\.\d+\.\d+/.test(version) ? version : undefined
}

/** There is an add-on, but nobody can tell which version. */
class UnknownVersion extends Error {}

/** The version of the add-on that was placed. None when it is missing, cut off or damaged, but not when it can't be read: it may be newer. */
async function placedVersion(folder: string): Promise<string | undefined> {
  try { return await versionIn(folder) } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    // Without a code it was read, and what is in it makes no sense.
    if (code === undefined || ['ENOENT', 'ENOTDIR', 'EISDIR'].includes(code)) return undefined
    throw new UnknownVersion(`The version can't be read: ${code}`)
  }
}

/** The numbers count first. With the same numbers, 1.0.0-beta.1 comes before 1.0.0. */
function isOlder(a: string, b: string): boolean {
  const compare = (x: string, y: string) => x.localeCompare(y, 'en', { numeric: true })
  const numbers = (v: string) => /^[\d.]*/.exec(v)![0], suffix = (v: string) => v.slice(numbers(v).length)
  return (compare(numbers(a), numbers(b)) || Number(!suffix(a)) - Number(!suffix(b)) || compare(suffix(a), suffix(b))) < 0
}

/** Everything in one part of an add-on folder, as paths from that folder. */
async function entriesOf(folder: string, part: string): Promise<{ path: string; isFile: boolean }[]> {
  if ((await stat(join(folder, part))).isFile()) return [{ path: part, isFile: true }]
  const entries = await readdir(join(folder, part), { recursive: true, withFileTypes: true })
  return entries.map((e) => ({ path: relative(folder, join(e.parentPath, e.name)), isFile: e.isFile() }))
}

/** Whether everything in the source is in the folder too, byte by byte. What can't be compared counts as the same, so it stays as it is. */
async function isSame(source: string, folder: string): Promise<boolean> {
  try {
    const files = (await Promise.all(PARTS.map((part) => entriesOf(source, part)))).flat().filter((e) => e.isFile)
    const same = await Promise.all(files.map(async ({ path }) => {
      const wanted = await whenFree(() => readFile(join(source, path)))
      return whenFree(() => readOrdinary(join(folder, path), Infinity)).then((there) => wanted.equals(there), (error: NodeJS.ErrnoException) => { if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code ?? '')) return false; throw error })
    }))
    return !same.includes(false)
  } catch { return true }
}

const noneIfMissing = (error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return []; throw error }

/** Copies the add-on into the app's own folder, because the app's program files may move with every update. Returns where it is. */
export async function placeAddon(source: string, dataDir: string): Promise<string> {
  const folder = placeIn(dataDir)
  const version = await versionIn(source)
  if (version === undefined) throw new Error('The add-on has no version')
  /** Another copy of the app may be newer than this one. Two builds of the same version only exist before a release, and there the last one that was started counts. */
  const isThere = async () => {
    const there = await placedVersion(folder)
    return there !== undefined && !isOlder(there, version) && (isOlder(version, there) || await isSame(source, folder))
  }
  if (await isThere()) return folder

  await withLock(join(dataDir, 'addon.lock'), async (stillMine) => {
    if (await isThere()) return
    // Everything is read before anything is changed. Then one step at a time, so nothing goes on after a failure.
    const wanted = (await Promise.all(PARTS.map((part) => entriesOf(source, part)))).flat()
    const files = await Promise.all(wanted.filter((e) => e.isFile && e.path !== MANIFEST).map(async ({ path }) => ({ path, bytes: await readFile(join(source, path)) })))
    const manifest = await readFile(join(source, MANIFEST))
    const old = (await Promise.all(PARTS.map((part) => entriesOf(folder, part).catch(noneIfMissing)))).flat()

    // This computer may have slept meanwhile, and another copy may have placed a newer one.
    const remove = async (path: string) => { await stillMine(); await rm(join(folder, path), { recursive: true, force: true, maxRetries: 5 }) }
    const write = async (path: string, bytes: Uint8Array) => { await stillMine(); await writePrivately(join(folder, path), bytes) }
    await remove(MANIFEST)
    // Folders go as a whole.
    const names = new Set([...PARTS, ...wanted.map((e) => e.path)])
    for (const { path } of old) if (!names.has(path) && names.has(dirname(path))) await remove(path)
    for (const { path, bytes } of files) await write(path, bytes)
    await write(MANIFEST, manifest)
  }).catch(async (error: unknown) => {
    // Another copy may have done it in the meantime.
    if (!await isThere().catch(() => false)) throw error
  })
  return folder
}

/** Why the add-on could not be placed, in plain words. The text of the error itself is for nobody's screen. */
export function whyNotPlaced(error: unknown, dataDir: string): string {
  if (error instanceof LockTaken) return 'Another copy of the app is preparing it.'
  if (error instanceof UnknownVersion) return "The one that is there is in use, or can't be read."
  const code = (error as NodeJS.ErrnoException).code ?? ''
  if (['ENOSPC', 'EDQUOT'].includes(code)) return 'The disk is full.'
  if (['EACCES', 'EPERM', 'EROFS'].includes(code)) return `The folder ${dataDir} can't be written to.`
  return 'Copying it failed.'
}

/** PowerShell and the Command Prompt share only double quotes, and in those PowerShell reads some signs as more than text. Such a name is quoted for PowerShell alone. */
const forWindows = (text: string) => (/[$`“”„]/.test(text) ? `'${text.replace(/['‘’‚‛]/g, '$&$&')}'` : `"${text}"`)

/** What to type in a terminal to install the add-on from a folder. The second step only makes sense after the first. On Windows they are two lines, because its usual PowerShell doesn't know `&&`. */
export function installCommand(folder: string, platform: NodeJS.Platform): string {
  // Typed text is not a script: there a percent sign must not be doubled.
  const quoted = platform === 'win32' ? forWindows(folder) : forSh(folder)
  return [`claude plugin marketplace add ${quoted}`, `claude plugin install ${APP_ID}@${APP_ID}`].join(platform === 'win32' ? '\n' : ' && ')
}

/** What to type in a terminal to remove the add-on, wherever it was installed from. The second step runs whatever the first did: the add-on may be gone already, and its source must not stay behind. */
export const removeCommand = (platform: NodeJS.Platform): string =>
  [`claude plugin uninstall ${APP_ID}@${APP_ID}`, `claude plugin marketplace remove ${APP_ID}`].join(platform === 'win32' ? '\n' : '; ')

/** The same for one that is installed for some projects only, as Claude Code records it. It has to be typed in the folder of such a project. */
export const removeFromProject = (scope: string): string => `claude plugin uninstall ${APP_ID}@${APP_ID} --scope ${scope}`

/** Fetches a newer version, wherever it was installed from. One from a data folder is used from there, so a newer copy in it needs no command. */
export const UPDATE_COMMAND = `claude plugin update ${APP_ID}@${APP_ID}`
/** For one that is installed but switched off. */
export const ENABLE_COMMAND = `claude plugin enable ${APP_ID}@${APP_ID}`

/** All there is to type for the add-on in this data folder. The folder is named in full, because Claude Code would take `data/addon` for a place on GitHub. */
export const addonCommands = (dataDir: string, platform: NodeJS.Platform): AddonCommands => ({
  addonCommand: installCommand(placeIn(resolve(dataDir)), platform),
  removeCommand: removeCommand(platform),
  typeIn: platform === 'win32' ? 'PowerShell' : 'a terminal',
})
