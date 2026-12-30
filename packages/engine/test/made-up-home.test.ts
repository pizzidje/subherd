import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { defaultClaudeDir, defaultDataDir, pluginsDirOf } from '../src/index.js'

const NAMES = ['HOME', 'USERPROFILE', 'CLAUDE_CONFIG_DIR', 'SUBHERD_HOME'], real = userInfo().homedir
const start = (env?: NodeJS.ProcessEnv) => spawnSync(process.execPath, ['-p', '1'], { encoding: 'utf8', ...(env ? { env } : {}) }).stdout.trim()

test('no test sees the home folder of whoever runs it', () => { for (const path of [homedir(), defaultClaudeDir(), defaultDataDir(), pluginsDirOf(defaultClaudeDir())]) { expect(path).toContain('nobody-'); expect(path).not.toBe(real) } })
test('a program that a test starts has the made-up folders', () => { expect(start()).toBe('1'); expect(spawnSync(process.execPath, ['-p', 'os.homedir()'], { encoding: 'utf8' }).stdout.trim()).toBe(homedir()) })
test.each(NAMES)('without a made-up %s it does not start', (name) => {
  for (const value of [undefined, '', join(real, '.claude'), join(real, '.subherd', 'open'), real]) expect(() => start({ ...process.env, [name]: value }), String(value)).toThrow(`A test starts a program without a made-up ${name}`)
  expect(() => spawn(process.execPath, { env: {} })).toThrow('without a made-up'); expect(() => execFileSync(process.execPath, ['-p', '1'], { env: {} })).toThrow('without a made-up')
  expect(start({ ...process.env, [name]: join(tmpdir(), 'elsewhere') })).toBe('1')
})
