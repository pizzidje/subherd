import { homedir } from 'node:os'
import { join } from 'node:path'
import { APP_ID } from './brand.js'
import { isMissing, readOrdinary, stampOf, whenFree } from './files.js'

/** The same for the plugin from the public repository and for the copy that the apps offer. */
const ID = `${APP_ID}@${APP_ID}`

/** Where Claude Code keeps its plugins and its record of them: beside the logs, unless its own variable names another folder. */
export function pluginsDirOf(claudeDir: string, env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  const named = env.CLAUDE_CODE_PLUGIN_CACHE_DIR
  return named ? named.replace(/^~(?=$|[\\/])/, () => home) : join(claudeDir, 'plugins')
}

const recordIn = (pluginsDir: string) => join(pluginsDir, 'installed_plugins.json')
const objectOr = (value: unknown): Record<string, unknown> | undefined => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined)
const read = async (path: string, once = false): Promise<Record<string, unknown> | undefined> => objectOr(JSON.parse((await (once ? readOrdinary(path) : whenFree(() => readOrdinary(path)))).toString()))

/** Another text whenever the answer below may be another one. */
export const addonStamp = (pluginsDir: string): Promise<string> => stampOf(recordIn(pluginsDir))

/**
 * For whom the add-on is installed, by Claude Code's own record: `user` for all projects, `project` and `local` for some. Empty when it
 * isn't. Nothing when nobody can tell: the record can't be read at the moment, or is in a form that this app doesn't know. `once`
 * doesn't wait for a record that is in use, for a caller who looks again anyway.
 */
export async function addonScopes(pluginsDir: string, once = false): Promise<string[] | undefined> {
  try {
    const plugins = objectOr((await read(recordIn(pluginsDir), once))?.plugins), found = plugins && (plugins[ID] ?? [])
    if (!Array.isArray(found)) return undefined
    return [...new Set(found.map((entry) => { const scope = objectOr(entry)?.scope; return typeof scope === 'string' ? scope : 'unknown' }))]
  } catch (error) { return isMissing(error) ? [] : undefined }
}

/**
 * Whether the user has switched the add-on off. Claude Code's settings can hold keys, so only `subherd addon` asks this, once, and
 * nothing but this one entry leaves the function. A running dashboard never opens that file.
 */
export async function isSwitchedOff(claudeDir: string): Promise<boolean> {
  try { return objectOr((await read(join(claudeDir, 'settings.json')))?.enabledPlugins)?.[ID] === false } catch { return false }
}
