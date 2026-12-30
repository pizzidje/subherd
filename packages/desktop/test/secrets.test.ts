import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { hider, runHidden, runMain, withoutDebug } from '../secrets.mjs'

// All values are made up. The programs that say them are Node with a few words of code.
const require = createRequire(import.meta.url), sha = (text: string) => createHash('sha256').update(text).digest('hex')
const PASSWORD = 'made-up-$ecret.*"word', DASHES = '-'.repeat(5)
// Put together here, because the search for secrets in what becomes public would take the lines for some.
const [ONE, TWO] = ['One', 'Two'].map((n) => Buffer.from(`MadeUpKeyLine${n}`).toString('base64').replace(/=+$/, '')) as [string, string]
const PEM = `${DASHES}BEGIN PRIVATE KEY${DASHES}\n${ONE}\n${TWO}\nab==\n${DASHES}END PRIVATE KEY${DASHES}\n`

test('a value is hidden wherever it stands, and so are its lines and its hash', () => {
  const hide = hider([PASSWORD, PEM, undefined, ''])
  expect(hide(`-P ${PASSWORD} -T x, ${PASSWORD}${PASSWORD}`)).toBe('-P *** -T x, ******'); expect(hide(`-P ${sha(PASSWORD)} (sha256 hash)`)).toBe('-P *** (sha256 hash)')
  expect(hide(`'${TWO}' is no file`)).toBe("'***' is no file"); expect(hide(JSON.stringify({ PASSWORD }))).toBe('{"PASSWORD":"***"}'); expect(hide(JSON.stringify({ PEM }))).toBe('{"PEM":"***"}'); expect(hide(sha(PEM))).toBe('***')
  expect(hider([` ${PASSWORD}\n`])(`-P ${PASSWORD} ${sha(PASSWORD)}`)).toBe('-P *** ***'); expect(hider([])('as it was')).toBe('as it was')
})
test('a longer value goes first, so that nothing of it stays behind a shorter one', () => { expect(hider(['made-up-', 'made-up-longer'])('made-up-longer made-up-x')).toBe('*** ***x') })
test('a very short piece is hidden only when a line says nothing else, because the text would become unreadable', () => {
  const hide = hider([PEM, 'e']); expect(hide('  ab==')).toBe('  ***'); expect(hide('signed the app: ab==c')).toBe('signed the app: ab==c'); expect(hide('e')).toBe('***')
})
test("the name of whoever signs stays out of the log, though it is in the app", () => {
  const hide = hider([]), of = (kind: string) => `${kind}: Made Up (MADEUP1234)`
  expect(hide(`  • signing         file=release/mac/Subherd.app identityName=${of('Developer ID Application')} identityHash=0 provisioningProfile=none`)).toBe('  • signing         file=release/mac/Subherd.app identityName=Developer ID Application: *** identityHash=0 provisioningProfile=none')
  expect(hide(`"${of('Apple Development')}" and ${of('Developer ID Installer')}: no identity found`)).toBe('"Apple Development: ***" and Developer ID Installer: ***: no identity found'); expect(hide('Developer ID Application: none')).toBe('Developer ID Application: none')
})

/** Runs a few words of code, and gives back all that comes out of the filter. */
async function said(code: string, values: (string | undefined)[], env: NodeJS.ProcessEnv = {}) {
  let out = '', err = ''; const code_ = await runHidden(process.execPath, ['-e', code], { env: { ...process.env, ...env }, values, out: { write: (text: string) => { out += text } }, err: { write: (text: string) => { err += text } } })
  return { code: code_, out, err }
}
test('a value that comes in pieces is hidden, on both ways out, and at the end without a new line', async () => {
  const pieces = (way: string) => `const all = 'é ' + process.env.MADE_UP + ' é'; let at = 0; const bytes = Buffer.from(all); const t = setInterval(() => { if (at < bytes.length) process.${way}.write(bytes.subarray(at, at += 3)); else clearInterval(t) }, 5)`
  expect(await said(pieces('stdout'), [PASSWORD], { MADE_UP: PASSWORD })).toEqual({ code: 0, out: 'é *** é', err: '' }); expect(await said(pieces('stderr'), [PASSWORD], { MADE_UP: PASSWORD })).toEqual({ code: 0, out: '', err: 'é *** é' })
})
test('what programs further down write straight to the terminal is hidden too, and so is an error that nobody caught', async () => {
  const inner = "require('child_process').spawnSync(process.execPath, ['-e', 'console.log(process.env.MADE_UP)'], { stdio: 'inherit' })", deep = await said(inner, [PASSWORD], { MADE_UP: PASSWORD }); expect(deep.out).toBe('***\n')
  const thrown = await said('throw new Error(process.env.MADE_UP)', [PASSWORD], { MADE_UP: PASSWORD }); expect(thrown.code).toBe(1); expect(thrown.err).toContain('Error: ***'); expect(thrown.err).not.toContain(PASSWORD)
})
test('the end of the program is passed on', async () => {
  expect((await said('process.exit(3)', [])).code).toBe(3); expect((await said('process.stdout.write("last"); process.exitCode = 0', [])).out).toBe('last'); expect((await said("process.kill(process.pid, 'SIGKILL')", [])).code).not.toBe(0)
})
test('a build that fails ends with 1, though a part of electron-builder ends every program with 0', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-')), file = join(dir, "it's $a build.mjs"), needs = `import { createRequire } from 'node:module'; createRequire(${JSON.stringify(require.resolve('builder-util'))})('temp-file');`
  const ends = async (body: string) => { writeFileSync(file, `${needs} export async function main(line) { ${body} }`); let text = ''; const to = { write: (more: string) => { text += more } }; return { code: await runMain(pathToFileURL(file).href, ['--a', 'b "c" $d'], { env: process.env, values: [PASSWORD], out: to, err: to }), text } }
  try {
    expect(await ends('console.log(JSON.stringify(line)); return 0')).toEqual({ code: 0, text: '["--a","b \\"c\\" $d"]\n' }); expect((await ends('return 1')).code).toBe(1)
    expect(await ends(`throw new Error(${JSON.stringify(`no ${PASSWORD}`)})`)).toEqual({ code: 1, text: 'no ***\n' })
    const late = await ends(`setTimeout(() => { throw new Error(${JSON.stringify(`late ${PASSWORD}`)}) }, 20); return 0`); expect(late.code).toBe(1); expect(late.text).toContain('late ***'); expect((await ends("Promise.reject(new Error('late')); return 0")).code).toBe(1)
    expect((await ends('await new Promise(() => {})')).code).toBe(1); expect((await ends('process.exit(0)')).code).toBe(1) // It never said how it went.
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
})
const until = async (isSo: () => boolean) => { for (const end = Date.now() + 10_000; !isSo(); await new Promise((done) => setTimeout(done, 20))) if (Date.now() > end) throw new Error('It never happened') }
const isRunning = (pid: number) => { try { return process.kill(pid, 0) } catch { return false } }
/** A build of a program and its helper, each of which writes its number into a file, started by a process of its own as people do it. */
async function build(dir: string, program: string, helper: string) {
  const file = (name: string) => join(dir, name), says = (name: string) => `require('node:fs').writeFileSync(${JSON.stringify(file(name))}, String(process.pid)); setInterval(() => {}, 1000);`
  writeFileSync(file('helper.cjs'), `${helper}; ${says('helper')}`); writeFileSync(file('program.cjs'), `${program}; require('node:child_process').spawn(process.execPath, [${JSON.stringify(file('helper.cjs'))}], { stdio: 'inherit' }); ${says('program')}`)
  writeFileSync(file('outer.mjs'), `import { runHidden } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../secrets.mjs')).href)}\nprocess.exitCode = await runHidden(process.execPath, [${JSON.stringify(file('program.cjs'))}], { env: process.env, values: [${JSON.stringify(PASSWORD)}], patience: 300 })`)
  const outer = spawn(process.execPath, [file('outer.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] }); let text = ''; for (const from of [outer.stdout, outer.stderr]) from.on('data', (more) => { text += more })
  const ended = new Promise<number | null>((done) => outer.on('close', done)), pids = () => ['program', 'helper'].map((name) => (existsSync(file(name)) ? Number(readFileSync(file(name), 'utf8')) : 0))
  await until(() => pids().every(Boolean)); return { outer, ended, pids: pids(), text: () => text }
}
const STUBBORN = "for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => {})"
// Windows has no signals that a program could pass on.
test.skipIf(process.platform === 'win32').each([['SIGTERM', 143, ''], ['SIGINT', 130, ''], ['SIGHUP', 129, ''], ['SIGTERM', 143, STUBBORN], ['SIGTERM', 143, "process.on('SIGTERM', () => process.exit(0))"]] as const)('%s to the build alone ends all of it with %i, also what does not listen: %s', async (signal, code, program) => {
  const dir = mkdtempSync(join(tmpdir(), 'stopped-')); let pids: number[] = []
  try {
    const all = await build(dir, program, STUBBORN); pids = all.pids; expect(pids.every(isRunning)).toBe(true)
    const at = Date.now(); all.outer.kill(signal); expect(await all.ended).toBe(code); expect(Date.now() - at).toBeLessThan(4_000); await until(() => !pids.some(isRunning))
  } finally { for (const pid of pids) if (isRunning(pid)) process.kill(pid, 'SIGKILL'); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
})
test.skipIf(process.platform === 'win32')('a helper that holds on to the output does not hold up the end, and half a value is not shown', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'held-')); let pids: number[] = []
  try {
    const all = await build(dir, '', `process.stdout.write(${JSON.stringify(`whole\n-P ${PASSWORD.slice(0, 12)}`)})`); pids = all.pids; await until(() => all.text().includes('whole'))
    const at = Date.now(); process.kill(pids[0]!, 'SIGKILL'); expect(await all.ended).toBe(1); expect(Date.now() - at).toBeLessThan(3_000); expect(all.text()).toBe('whole\n'); await until(() => !pids.some(isRunning))
  } finally { for (const pid of pids) if (isRunning(pid)) process.kill(pid, 'SIGKILL'); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
})
test('the way electron-builder itself reports a failed import of the certificate shows nothing', async () => {
  // Its own function, with a program that fails like `security` does.
  const code = `require(${JSON.stringify(require.resolve('builder-util'))}).exec(process.execPath, ['-e', 'console.error(process.argv.at(-1)); process.exit(1)', 'import', '-P', process.env.MADE_UP]).catch((e) => { console.error(e.message); process.exitCode = 1 })`
  const safe = 'made-up-secret-word', { err } = await said(code, [safe], { MADE_UP: safe }); expect(err).toContain('-P ***'); expect(err).not.toContain(safe); expect(err).not.toContain(sha(safe))
  const loud = await said(code, [safe], { MADE_UP: safe, DEBUG: 'electron-builder*' }); expect(loud.err + loud.out).toContain('executing'); expect(loud.err + loud.out).not.toMatch(new RegExp(`${safe}|${sha(safe)}`))
})
test('an Apple key given as text is not repeated by the program that expected a file', async () => {
  const { err } = await said("const e = process.env.MADE_UP; console.error('Error: The file ' + JSON.stringify(e) + ' does not exist: ' + e)", [PEM], { MADE_UP: PEM }); expect(err).not.toMatch(/TWFkZ|PRIVATE/)
})

test('with a certificate nothing makes the tools talk more, without one it stays as people set it', () => {
  const env = { PATH: '/bin', DEBUG: '*', NODE_DEBUG: 'child_process', NODE_DEBUG_NATIVE: 'x', DEBUG_DMG: 'true', FPM_DEBUG: 'true', NM_DEBUG_LEVEL: '2', ACTIONS_STEP_DEBUG: 'true', BUGS: '1' }
  expect(withoutDebug(env, ['', PASSWORD])).toEqual({ PATH: '/bin', BUGS: '1' }); expect(withoutDebug(env, [undefined, '', ' '])).toEqual(env); expect(env.DEBUG).toBe('*')
})

test('the command that builds goes through all this: its own mistakes end with 1, and no made-up value is said', () => {
  const run = (env: Record<string, string>, ...words: string[]) => { const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, '../package.mjs'), ...words], { encoding: 'utf8', env: { ...process.env, CSC_LINK: '', CSC_KEY_PASSWORD: '', APPLE_API_KEY: '', APPLE_API_KEY_ID: '', APPLE_API_ISSUER: '', ...env } }); return { status, said: stdout + stderr } }
  const quick = run({}, '--quick'); expect(quick.status).toBe(1); expect(quick.said).toMatch(/^Usage: npm run package:desktop/)
  expect(run({ npm_config_release: 'true' })).toEqual({ status: 1, said: 'npm kept --release for itself. Two hyphens before it pass it on: npm run package:desktop -- --release\n' })
  const debug = run({ CSC_KEY_PASSWORD: PASSWORD, NODE_DEBUG: 'child_process' }); expect(debug).toEqual({ status: 1, said: 'NODE_DEBUG makes Node show the certificate and its password. Unset it first.\n' })
  if (process.platform === 'darwin') expect(run({ CSC_LINK: 'neither/a-file//nor-base64', CSC_KEY_PASSWORD: PASSWORD }, `--${process.arch}`)).toEqual({ status: 1, said: 'CSC_LINK is neither a certificate in base64 nor a file that exists.\n' })
})
