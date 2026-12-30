import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FakeClaude } from '../../engine/test/fake-claude.js'
import { ORDINARY, writeHostile, writeOrdinary } from '../../engine/test/hostile-logs.js'
import { run } from '../src/cli.js'
import { FakeTerminal } from './fake-terminal.js'

/** All the app itself has a terminal do: its screen, mouse, whole pictures at once, single lines, colours. */
const OWN = /\x1b\[\?(?:1049|25|2004|1000|1006|2026)[hl]|\x1b\[(?:H|[JK]|\d+;1H|0(?:;[\d;]+)?m)|\r?\n/g
/** Everything a terminal could obey, or that changes how the text beside it reads. */
const OBEYED = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u

let fake: FakeClaude, terminal: FakeTerminal
beforeEach(() => { fake = new FakeClaude(); terminal = new FakeTerminal(140, 40); writeOrdinary(fake); writeHostile(fake); vi.stubEnv('CLAUDE_CONFIG_DIR', fake.claudeDir); vi.stubEnv('SUBHERD_HOME', fake.dataDir) })
afterEach(() => { vi.unstubAllEnvs(); fake.remove() })
const start = (...args: string[]) => run(args, { stdin: terminal.stdin, stdout: terminal.stdout, stderr: terminal.stdout, env: { TERM: 'xterm-256color' }, platform: 'darwin' }, join(fake.root, 'no-addon'))

test('hostile logs send the terminal nothing but text, in every view, and ordinary runs stay right', async () => {
  const ended = start(), seen = new Set<string>(), DOWN = '\x1b[B', END = '\x1b[F', HOME = '\x1b[H'
  /** Only the details can be left but have nothing to choose. */
  const inDetails = () => /Esc back/.test(terminal.lines.at(-1)!) && !terminal.text.includes('Arrows move')
  /** Presses a key and waits until the picture follows, or for a moment, because some keys change nothing. */
  const press = async (keys: string) => { const before = terminal.text; terminal.press(keys); await vi.waitFor(() => expect(terminal.text).not.toBe(before), { timeout: 50, interval: 2 }).catch(() => {}); for (const line of terminal.lines) seen.add(line) }
  /** Opens everything in the list from the top, and looks at the start and the end of its details. */
  const openAll = async () => {
    for (let last = ''; last !== terminal.text;) {
      last = terminal.text; await press('\r')
      if (inDetails()) { await press(END); terminal.click('Esc back'); await vi.waitFor(() => expect(inDetails()).toBe(false), { interval: 5 }) }
      await press(DOWN)
    }
  }
  await vi.waitFor(() => expect(terminal.text).toMatch(/Running [1-9]/), { timeout: 10_000, interval: 5 }); await press(HOME); await openAll(); await press('f'); await openAll(); await press('x'); await press('z')
  await press('q'); expect(await ended).toBe(0); await vi.waitFor(() => expect(terminal.onSecondScreen).toBe(false))

  const all = [...seen].join('\n'); expect(all).toContain('EVIL')
  expect([ORDINARY.project, ORDINARY.step, `${ORDINARY.progress}%`, ORDINARY.report, ORDINARY.failing, 'Run the cart tests'].filter((part) => !all.includes(part))).toEqual([])
  expect(all).not.toMatch(/Infinity|NaN|undefined|\[object/)
  expect(OBEYED.exec(terminal.output.replace(OWN, ''))).toBeNull()
}, 60_000)

test('the plain list of hostile logs is only text too', async () => {
  expect(await start('--plain')).toBe(0); expect(OBEYED.exec(terminal.output.replace(/\n/g, ''))).toBeNull()
  expect(terminal.output).toMatch(new RegExp(`${ORDINARY.working} +Working +${ORDINARY.progress}%`)); expect(terminal.output).toMatch(new RegExp(`${ORDINARY.finished} +Finished +100%`)); expect(terminal.output).not.toMatch(/Infinity|NaN|undefined/)
})
