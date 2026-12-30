import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { APP_ID, BACKGROUND_VARIABLE, HOME_VARIABLE } from '@subherd/engine'
import type { App, BrowserWindow } from 'electron'

/** The same folder can be written in many ways: through a link, or in capitals on most Macs. */
function isSame(a: string, b: string): boolean {
  // A path below a file, or one that may not be looked at, is an error here. It must not end the app.
  const [one, other] = [a, b].map((path) => { try { return statSync(path, { bigint: true }) } catch { return undefined } })
  return one && other ? one.dev === other.dev && one.ino === other.ino : resolve(a) === resolve(b)
}

/**
 * How a window opens: as people expect, or for tests behind the others, or so that nobody sees it. The last only counts with the
 * data in a folder of its own. Otherwise the variable alone could leave somebody with an app that runs on their data out of sight.
 */
export function howToShow(env: NodeJS.ProcessEnv, platform: string, own = join(homedir(), `.${APP_ID}`)): 'seen' | 'behind' | 'unseen' {
  const wish = env[BACKGROUND_VARIABLE], home = env[HOME_VARIABLE]
  if (wish === '1') return 'behind'
  if (wish !== 'hidden' || !home || isSame(home, own)) return 'seen'
  return platform === 'darwin' ? 'unseen' : 'behind'
}

/**
 * For trying a finished app on a Mac that somebody works at. The page works as in front, but nothing of it can be seen, clicked or
 * typed into. Has to be called before there is a window; what it returns is for each window. The tests hide an app that isn't packed
 * from outside (behind.cjs), and a packed one lets nobody do that.
 */
export function goUnseen(app: App): (window: BrowserWindow) => void {
  // As a program without a face it can't come to the front. "accessory" is not enough: that one still takes the keyboard.
  app.setActivationPolicy('prohibited')
  return (window) => { window.setOpacity(0); window.setIgnoreMouseEvents(true) }
}
