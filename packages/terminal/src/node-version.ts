// Part of the first file, so nothing newer than Node 12 may be used here.
import { APP_NAME } from '../../engine/src/brand.js'

/** Why this Node can't run the app, when it can't. The numbers are those of `engines` in the workspace's manifest. */
export function tooOld(version: string): string | undefined {
  const [major, minor] = version.split('.').map(Number)
  if (major! > 22 || (major === 22 && minor! >= 12)) return undefined
  return `${APP_NAME} needs Node 22.12 or later. You have ${version}.`
}
