import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

/** The builds that went on after one had failed. */
const late: string[] = []
vi.mock('esbuild', () => ({
  build: async ({ format, outfile, outdir }: { format: string; outfile?: string; outdir?: string }) => {
    if (format === 'cjs') throw new Error('this build fails')
    await new Promise((r) => setTimeout(r, 200))
    const file = outfile ?? join(outdir!, 'screens.js')
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, ''); late.push(format)
  },
}))
const { makePackage } = await import('../package.mjs')

let scratch: string, temporary: string
beforeEach(() => { late.length = 0; scratch = mkdtempSync(join(tmpdir(), 'build-')); temporary = join(scratch, 'temporary'); mkdirSync(temporary) })
afterEach(() => { vi.unstubAllEnvs(); rmSync(scratch, { recursive: true, force: true }) })

test('a build that fails is reported only when the others have ended, so that none writes into the removed folder again', async () => {
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, temporary)
  await expect(makePackage({ from: scratch, vsix: join(scratch, 'x.vsix') })).rejects.toThrow('this build fails')
  expect(late.sort()).toEqual(['esm', 'iife']); expect(readdirSync(temporary)).toEqual([])
})

// Windows ends a program that is sent such a signal without telling it.
test.skipIf(process.platform === 'win32').each(['SIGINT', 'SIGTERM'])('the folder that is packed from is removed on %s, and the program ends by it', async (signal) => {
  const home = join(scratch, 'home'), vsix = join(scratch, 'x.vsix')
  // A program of its own, which sends itself the signal as soon as the folder is there, in the middle of the build.
  const script = `
    import { readdirSync } from 'node:fs'
    const { makePackage } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../package.mjs')).href)})
    const look = setInterval(() => { if (readdirSync(process.env.TMPDIR).some((n) => n.startsWith('subherd-package-'))) { clearInterval(look); console.log('there'); process.kill(process.pid, ${JSON.stringify(signal)}) } }, 1)
    await makePackage({ vsix: ${JSON.stringify(vsix)} })`
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TMPDIR: temporary, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), SUBHERD_HOME: join(home, '.subherd') }, stdio: ['ignore', 'pipe', 'ignore'],
  })
  let said = ''
  child.stdout.on('data', (data) => { said += data })
  const [, by] = await once(child, 'exit')
  expect(said).toContain('there'); expect(by).toBe(signal)
  expect(readdirSync(temporary).filter((n) => n.startsWith('subherd-package-'))).toEqual([]); expect(existsSync(vsix)).toBe(false)
}, 60_000)
