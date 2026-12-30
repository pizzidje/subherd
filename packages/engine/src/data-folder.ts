import { readlinkSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pluginsDirOf } from './addon-state.js'
import { APP_NAME, HOME_VARIABLE } from './brand.js'

const MOST_LINKS = 40

/** The part of a path that exists, by its real name, and the names after it that don't exist yet. */
interface Place { real: string; missing: string[] }

function placeOf(path: string, links = 0): Place {
  const missing: string[] = []
  for (let at = resolve(path); ; at = dirname(at)) {
    try { return { real: realpathSync.native(at), missing } } catch { /* It doesn't exist, or it is a link to something that doesn't. */ }
    let target: string | undefined
    try { target = resolve(realpathSync.native(dirname(at)), readlinkSync(at)) } catch { /* No link. */ }
    if (target !== undefined && links < MOST_LINKS) return placeOf(join(target, ...missing), links + 1)
    if (dirname(at) === at) return { real: at, missing }
    missing.unshift(basename(at))
  }
}

/** The same folder can have two names, as on a Mac below /System/Volumes/Data. Some network folders have no number, and then the name has to do. */
function isSame(a: string, b: string): boolean {
  if (a === b) return true
  try {
    const x = statSync(a, { bigint: true }), y = statSync(b, { bigint: true })
    return x.ino !== 0n && x.ino === y.ino && x.dev === y.dev
  } catch { return false }
}

/** For names of which none exists: nobody can tell yet whether the system will see a difference, so there is none. */
const plain = (name: string) => name.normalize('NFC').toLowerCase()

/** Whether the first folder is the second one or lies in it. */
function isWithin(inner: Place, outer: Place): boolean {
  // Where one name exists and the other doesn't, they are two folders.
  if (outer.missing.length) return isSame(inner.real, outer.real) && outer.missing.every((name, i) => inner.missing[i] !== undefined && plain(inner.missing[i]) === plain(name))
  for (let at = inner.real; ; at = dirname(at)) {
    if (isSame(at, outer.real)) return true
    if (dirname(at) === at) return false
  }
}

/** Every folder that is Claude Code's: the one that is named, the usual one, which others may use, and the one for plugins. */
export function claudeFolders(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const usual = join(home, '.claude'), named = env.CLAUDE_CONFIG_DIR || usual
  return [named, usual, pluginsDirOf(named, env, home)]
}

/** What the app has in its data folder. Each could be a link to somewhere else. */
const OURS = ['addon', 'desktop', 'notes', 'open', 'ratings', 'summaries']

/**
 * Why the app must not use this data folder, in one sentence for the user. Nothing when it may. It would take Claude Code's
 * `settings.json` for its own, and nothing in the Claude folder is ever written. Everything that writes asks this first.
 */
export function whyRefused(dataDir: string, folders = claudeFolders()): string | undefined {
  const theirs = folders.map((folder) => placeOf(folder)), isClaudes = (place: Place) => theirs.some((folder) => isWithin(place, folder) || isWithin(folder, place))
  if (isClaudes(placeOf(dataDir))) return `${APP_NAME} can't start, because its data folder is Claude Code's own folder, or is in it or around it: set ${HOME_VARIABLE} to another folder.`
  const link = OURS.find((name) => isClaudes(placeOf(join(dataDir, name))))
  return link && `${APP_NAME} can't start, because "${link}" in its data folder is a link to Claude Code's own folder, or into it or around it: remove that link.`
}
