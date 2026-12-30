import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { expectMode } from '../../engine/test/helpers.js'
import { buildMac } from '../../../scripts/release/mac.mjs'

// All values are made up, and nothing is built: `build` stands for packages/desktop/package.mjs.
const line = '-'.repeat(5), KEY = `${line}BEGIN PRIVATE KEY${line}\nTWFkZVVw\n${line}END PRIVATE KEY${line}\n`
const SECRETS = { CSC_LINK: 'bWFkZSB1cA==', CSC_KEY_PASSWORD: 'made-up-password', APPLE_API_KEY_BASE64: Buffer.from(KEY).toString('base64'), APPLE_API_KEY_ID: 'made-up-id', APPLE_API_ISSUER: 'made-up-issuer' }
type Env = Record<string, string | undefined>
interface How { env: Env; values: (string | undefined)[] }

let folder: string
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'mac-')) })
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
const never = async () => { throw new Error('It was built.') }

test('a version for people is not built without a signature', async () => {
  for (const env of [{}, Object.fromEntries(Object.keys(SECRETS).map((name) => [name, '']))]) for (const version of ['1.0.0', '1.0.0-beta.1', '0.0.1', '0.1.0', undefined]) await expect(buildMac({ version, env, folder, build: never }), version).rejects.toThrow('The secrets for signing are missing, and only a trial may go without a signature.')
})
test('without secrets the app of a trial is built without a signature, and the build hears nothing of them', async () => {
  for (const env of [{}, Object.fromEntries(Object.keys(SECRETS).map((name) => [name, '']))]) {
    const seen: [string[], How][] = []; expect(await buildMac({ version: '0.0.0-try', env: { ...env, PATH: '/bin' }, folder, build: async (words: string[], how: How) => { seen.push([words, how]); return 0 } })).toEqual({ code: 0, isSigned: false })
    expect(seen).toEqual([[['--mac'], { env: { PATH: '/bin' }, values: [] }]])
  }
  expect(readdirSync(folder)).toEqual([])
})
test('with all of them it is a release, and the key for Apple is a file for the owner alone while the build runs', async () => {
  let file = ''
  const result = await buildMac({ version: '1.0.0', env: { ...SECRETS, PATH: '/bin', DEBUG: 'electron-builder' }, folder, build: async (words: string[], { env, values }: How) => {
    expect(words).toEqual(['--mac', '--release']); file = env.APPLE_API_KEY!; expect(file.startsWith(folder)).toBe(true)
    const { APPLE_API_KEY_BASE64, ...rest } = SECRETS; expect(env).toEqual({ ...rest, PATH: '/bin', APPLE_API_KEY: file })
    expect(readFileSync(file, 'utf8')).toBe(KEY); expectMode(file, 0o600); expectMode(dirname(file), 0o700)
    expect(values).toEqual(expect.arrayContaining([...Object.values(SECRETS), KEY])); return 0
  } })
  expect(result).toEqual({ code: 0, isSigned: true }); expect(existsSync(file)).toBe(false); expect(readdirSync(folder)).toEqual([])
})
test('the key is gone also when the build fails', async () => {
  expect(await buildMac({ version: '1.0.0', env: SECRETS, folder, build: async () => { expect(readdirSync(folder)).toHaveLength(1); return 1 } })).toEqual({ code: 1, isSigned: false }); expect(readdirSync(folder)).toEqual([])
  await expect(buildMac({ version: '1.0.0', env: SECRETS, folder, build: async () => { throw new Error('broken') } })).rejects.toThrow('broken'); expect(readdirSync(folder)).toEqual([])
})
test('some of them are a mistake, and no reason to build without a signature', async () => {
  for (const name of Object.keys(SECRETS)) await expect(buildMac({ version: '0.0.0-try', env: { ...SECRETS, [name]: ' ' }, folder, build: never })).rejects.toThrow(`Only some of what signing needs is there: ${name} missing.`)
})
test('a key that is none is refused, and nobody repeats it', async () => {
  for (const wrong of ['made-up', KEY, Buffer.from('made-up').toString('base64'), Buffer.from(`x${KEY}`).toString('base64')]) {
    const said = await buildMac({ version: '1.0.0', env: { ...SECRETS, APPLE_API_KEY_BASE64: wrong }, folder, build: never }).then(() => '', (error: Error) => error.message)
    expect(said).toBe("APPLE_API_KEY_BASE64 is not the base64 of Apple's key file, whose name ends in .p8.")
  }
  expect(readdirSync(folder)).toEqual([])
})
test('no package runs in the process that gets the secrets from GitHub, only in the build that it starts', () => {
  const seen = new Set<string>(), look = (file: string) => {
    if (seen.has(file)) return; seen.add(file)
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/(?:^import [^\n]*?from |import\()'([^']+)'/gm)) if (name!.startsWith('.')) look(join(dirname(file), name!)); else expect(name, file).toMatch(/^node:/)
  }
  for (const name of ['mac', 'app', 'electron', 'files', 'tag', 'branches', 'environments', 'draft', 'published', 'addresses', 'placeholder']) look(join(import.meta.dirname, `../../../scripts/release/${name}.mjs`)); expect(seen.size).toBeGreaterThan(9)
})
