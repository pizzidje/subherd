// Runs before every test file (vitest.config.ts). No test may reach the folders of whoever runs it, also when the code it tests is
// broken. So the home folder and all that the app looks for are made up here, and a program that a test starts without them is refused.
import child from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { homedir, tmpdir, userInfo } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { afterAll } from 'vitest'

const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'nobody-')))
const MADE_UP = { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), SUBHERD_HOME: join(home, '.subherd'), CLAUDE_CODE_PLUGIN_CACHE_DIR: join(home, '.claude', 'plugins') }
Object.assign(process.env, MADE_UP)
if (homedir() !== home) throw new Error('The home folder can not be replaced here, so no test may run')
afterAll(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))

/** The real ones. The system knows them without any variable. */
const real = userInfo().homedir, OURS = ['.claude', '.subherd'].map((name) => join(real, name))
/** From one drive of Windows to another there is no relative path, only the whole one. */
const isIn = (folder: string, path: string) => { const way = relative(folder, path); return !way.startsWith('..') && !isAbsolute(way) }
const isReal = (path: string) => path === real || OURS.some((folder) => isIn(folder, path))

/** Why a program may not start with these variables. Nothing when it may. */
export function whyNotStarted(env: NodeJS.ProcessEnv): string | undefined {
  // Without the one for plugins, the app looks beside the logs, which are made up.
  const wrong = Object.keys(MADE_UP).find((name) => (env[name] ? isReal(env[name]) : name !== 'CLAUDE_CODE_PLUGIN_CACHE_DIR'))
  return wrong && `A test starts a program without a made-up ${wrong}`
}

type Start = (...args: unknown[]) => unknown
const all = child as unknown as Record<string, Start>
for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork']) {
  const start = all[name]!
  all[name] = Object.assign((...args: unknown[]) => {
    const options = args.slice(1).find((a) => typeof a === 'object' && a !== null && !Array.isArray(a)) as { env?: NodeJS.ProcessEnv } | undefined
    const why = whyNotStarted(options?.env ?? process.env)
    if (why) throw new Error(why)
    return start(...args)
  }, start)
}
syncBuiltinESMExports()
