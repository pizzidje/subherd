// Builds both installers for the Mac on GitHub: node scripts/release/mac.mjs
// It packs what app.mjs unpacked, with the Electron that electron.mjs fetched, and builds nothing itself. No package runs in this
// process. electron-builder runs in the one that it starts, and it sees the certificate, because it signs with it.
// With the certificate and Apple's key in the variables below, the app is signed and checked by Apple, or there is no app. Only a
// trial, such as 0.0.0-try, may do without them, and is built without a signature. Tells the next steps which of the two it was, as signed=yes or signed=no.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runMain, secretsOf, withoutDebug } from '../../packages/desktop/secrets.mjs'
import { isTrial, start, versionsOf } from './project.mjs'
import { tell } from './sums.mjs'

/** The key for Apple comes as text, because a secret can't be a file. */
const KEY = 'APPLE_API_KEY_BASE64', SECRETS = ['CSC_LINK', 'CSC_KEY_PASSWORD', KEY, 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']
const IS_KEY = /^-{5}BEGIN PRIVATE KEY-{5}\s[^]+\s-{5}END PRIVATE KEY-{5}\s*$/

/** `build` gets the words for packages/desktop/package.mjs, its variables and the values to hide, and gives back how it ended. */
export async function buildMac({ version, env, folder, build }) {
  const missing = SECRETS.filter((name) => !env[name]?.trim()), rest = Object.fromEntries(Object.entries(env).filter(([name]) => name !== KEY && (missing.length < SECRETS.length || !SECRETS.includes(name))))
  // The pages tell people that the app is signed. And macOS would not open this one.
  if (missing.length === SECRETS.length && !isTrial(version ?? '')) throw new Error('The secrets for signing are missing, and only a trial may go without a signature.')
  if (missing.length === SECRETS.length) return { code: await build(['--mac'], { env: rest, values: [] }), isSigned: false }
  if (missing.length) throw new Error(`Only some of what signing needs is there: ${missing.join(', ')} missing.`)
  const key = Buffer.from(env[KEY], 'base64').toString('utf8')
  if (!IS_KEY.test(key)) throw new Error(`${KEY} is not the base64 of Apple's key file, whose name ends in .p8.`)
  const place = mkdtempSync(join(folder, 'key-')), file = join(place, 'key.p8')
  try {
    writeFileSync(file, key, { mode: 0o600, flag: 'wx' })
    const all = { ...rest, APPLE_API_KEY: file }, values = [...secretsOf(all), env[KEY]], code = await build(['--mac', '--release'], { env: withoutDebug(all, values), values })
    return { code, isSigned: code === 0 }
  } finally { rmSync(place, { recursive: true, force: true, maxRetries: 5 }) }
}

await start(import.meta.filename, async () => {
  const { env } = process, build = (line, how) => runMain(pathToFileURL(join(import.meta.dirname, '../../packages/desktop/package.mjs')).href, line, how)
  // Node reads this one before anything here can take it away.
  if (env.NODE_DEBUG) throw new Error('NODE_DEBUG could make Node show the certificate and its password. Unset it first.')
  if (!env.RUNNER_TEMP) throw new Error('RUNNER_TEMP is missing. It names the folder for the key.')
  const { code, isSigned } = await buildMac({ version: versionsOf(join(import.meta.dirname, '../..')).version, env, folder: env.RUNNER_TEMP, build })
  if (code === 0) { console.log(isSigned ? 'Signed, and checked by Apple.' : 'Built without a signature, because this is a trial without secrets.'); tell('signed', isSigned ? 'yes' : 'no') }
  return code
})
