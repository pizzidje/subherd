import { mkdirSync, rmSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Dashboard, SettingsStore } from '@subherd/engine'
import { RatingStore } from '../../engine/src/ratings.js'
import { FakeClaude, says, user } from '../../engine/test/fake-claude.js'
import { runTerminal } from '../src/app.js'
import { FakeTerminal } from './fake-terminal.js'

const ESC = '\x1b', CLICKS_ON = '\x1b[?1000h\x1b[?1006h', CLICKS_OFF = '\x1b[?1006l\x1b[?1000l', RESTORED = `${CLICKS_OFF}\x1b[?2004l\x1b[?25h\x1b[?1049l`
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
let fake: FakeClaude, terminal: FakeTerminal, dashboard: Dashboard, running: Promise<void> | undefined

const agent = (id: string, name = id, ...rows: object[]) => { fake.meta(id, { agentType: name }); fake.add(fake.log(id), user('go'), ...rows) }
const over = (id: string, name = id, result = 'All fixed') => agent(id, name, says(`h-${id}`, { tool: 'SubagentHandback', input: { message: result } }))
const start = (columns?: number, rows?: number, mouse = true) => {
  terminal = new FakeTerminal(columns, rows); dashboard = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
  running = runTerminal({ stdin: terminal.stdin, stdout: terminal.stdout, dashboard, still: true, mouse })
  running.catch(() => {})
}
const until = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 5 })
const sees = (...parts: string[]) => until(() => { for (const part of parts) expect(terminal.text).toContain(part) })
const gone = (part: string) => until(() => expect(terminal.text).not.toContain(part))
const quit = async () => { terminal.press('q'); await running; running = undefined }
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => { fake = new FakeClaude() })
afterEach(async () => { if (running) { terminal.press('\x03'); await running.catch(() => {}) } running = undefined; vi.restoreAllMocks(); fake.remove() })

/** The shortest of several tries, because a busy computer makes some of them slow but the app makes all of them slow. */
async function fastest(tries: number, once: (i: number) => Promise<number>): Promise<number> {
  const all: number[] = []
  for (let i = 0; i < tries; i++) all.push(await once(i))
  return Math.min(...all)
}

test('shows agents, and a new one within a second', async () => {
  agent('a0', 'first-agent'); start(); await sees('first-agent', 'Running 1')
  expect(await fastest(4, async (i) => { const from = performance.now(); agent(`n${i}`, `new-agent-${i}`); await sees(`new-agent-${i}`); return performance.now() - from })).toBeLessThan(1_000)
}, 60_000)

test('without a Claude folder it says that nothing runs, and shows the first agent when there is one', async () => {
  rmSync(fake.claudeDir, { recursive: true }); start(); await sees('No subagents running. Start one in Claude Code and it appears here.')
  mkdirSync(fake.subagents, { recursive: true }); agent('a1', 'very-first'); await sees('very-first')
}, 30_000)

describe('keys', () => {
  test('arrows, Enter and Escape', async () => {
    agent('a1', 'one', says('m1', { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' } })); await pause(5); agent('a2', 'two'); start(80, 24); await sees('one', 'two')
    terminal.press(`${ESC}[C`); terminal.press('\r'); await sees('Work', 'Nothing yet.', 'Esc back'); expect(terminal.text).toContain('two'); expect(terminal.text).not.toContain('one')
    terminal.press(ESC); await sees('one', 'Enter details')
    terminal.press(`${ESC}OD`); terminal.press('\r'); await sees('Esc back'); terminal.press(`${ESC}[F`); await sees('Run the tests  now')
  }, 30_000)
  test('Escape works within 100 ms', async () => {
    agent('a1', 'one'); start(); await sees('Enter details')
    expect(await fastest(5, async () => { terminal.press('\r'); await sees('Esc back'); const from = performance.now(); terminal.press(ESC); await sees('Enter details'); return performance.now() - from })).toBeLessThan(100)
  }, 60_000)
  test('pasted text does nothing', async () => {
    agent('a1', 'one'); start(80, 24); await sees('Enter details'); expect(terminal.output).toContain('\x1b[?2004h')
    terminal.press(`${ESC}[200~quit\rq\x03${ESC}[201~`); terminal.press('f'); await sees('Nothing to improve right now.'); expect(terminal.onSecondScreen).toBe(true)
    // A paste in pieces, and one whose end never comes.
    terminal.press(`${ESC}[200~q`); terminal.press('q'); terminal.press(`q${ESC}[201~`); terminal.press(ESC); await sees('Enter details')
    terminal.press(`${ESC}[200~q`); await pause(2_500); expect(terminal.raw).toEqual([true]); await quit(); expect(terminal.raw).toEqual([true, false])
  }, 30_000)
  test('Ctrl+C twice gets out of a paste whose end got lost', async () => {
    agent('a1', 'one'); start(80, 24); await sees('Enter details')
    // One is only part of the text, also in the paste after this one.
    for (let i = 0; i < 2; i++) terminal.press(`${ESC}[200~a\x03b${ESC}[201~`)
    terminal.press('f'); await sees('Nothing to improve right now.'); expect(terminal.raw).toEqual([true])
    terminal.press(`${ESC}[200~a\x03b`); terminal.press('\x03'); await running; running = undefined; expect(terminal.raw).toEqual([true, false])
  }, 30_000)
  test('Ctrl+C does not make a broken paste last longer', async () => {
    agent('a1', 'one'); start(80, 24); await sees('Enter details'); const from = Date.now(), now = vi.spyOn(Date, 'now')
    terminal.press(`${ESC}[200~a`); await pause(50); now.mockReturnValue(from + 900); terminal.press('\x03'); await pause(50)
    // More than a second after the letter, but not after Ctrl+C.
    now.mockReturnValue(from + 1_500); await pause(1_300); terminal.press('f'); await sees('Nothing to improve right now.'); now.mockRestore()
  }, 30_000)
  test('letters with Ctrl or Alt do nothing', async () => {
    agent('a1', 'one'); start(80, 24); await sees('Enter details'); terminal.press('\x06'); terminal.press('\x11'); terminal.press(`${ESC}q`); await pause(150); expect(terminal.text).toContain('Enter details'); expect(terminal.onSecondScreen).toBe(true)
  }, 30_000)
})

test('details follow a running agent, and stop when it is over', async () => {
  agent('a1', 'one'); start(); await sees('Enter details'); terminal.press('\r'); await sees('Nothing yet.')
  fake.add(fake.log('a1'), says('m1', { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' } })); await sees('Run the tests  now')
  fake.add(fake.log('a1'), says('m2', { tool: 'SubagentHandback', input: { message: 'All fixed' } })); await sees('All fixed', 'Finished', 'u good')
  const read = vi.spyOn(dashboard, 'getDetails'); await pause(2_300); expect(read).not.toHaveBeenCalled()
  // A follow-up message starts another round.
  fake.add(fake.log('a1'), user('And now the rest')); await sees('Round 2', 'And now the rest')
}, 40_000)

test('a failed read is forgotten when a later one works', async () => {
  agent('a1', 'one'); start(); await sees('Enter details'); const read = vi.spyOn(dashboard, 'getDetails').mockRejectedValue(new Error('no'))
  terminal.press('\r'); await sees('Could not read this run.'); read.mockRestore(); await sees('Nothing yet.'); expect(terminal.text).not.toContain('Could not read')
}, 30_000)

test('evidence opens with its call in view', async () => {
  const failed = (id: string) => ({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } })
  agent('a1', 'one', ...['m1', 'm2', 'm3'].flatMap((m) => [says(m, { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }), failed(`t-${m}`)]), ...Array.from({ length: 60 }, (_, i) => says(`x${i}`, { tool: 'Read', input: { file_path: `/w/f${i}.ts` } })))
  start(80, 24); await sees('f feedback (1)'); terminal.press('f'); await sees('"Run the tests" failed 3 times.'); terminal.press('\r'); await until(() => expect(terminal.lines.some((l) => /^> .*Run the tests {2}failed/.test(l))).toBe(true))
  terminal.press(ESC); await sees('x dismiss')
}, 30_000)

describe('choices', () => {
  const failing = (id: string) => ({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } })
  const stuckAgent = () => agent('a1', 'one', ...['m1', 'm2', 'm3'].flatMap((m) => [says(m, { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }), failing(`t-${m}`)]))
  test('a rating is saved and can be taken back', async () => {
    over('a1', 'one'); start(); await sees('Finished (1)'); terminal.press('\r'); await sees('Enter close'); terminal.press(`${ESC}[B`); await sees('d poor')
    terminal.press('d'); await sees('Poor', 'd take back'); terminal.press('d'); await gone('Poor'); terminal.press('\r'); await sees('All fixed'); terminal.press('u'); await sees('Rated good'); terminal.press('u'); await gone('Rated good')
  }, 30_000)
  describe('while a rating is being saved', () => {
    /** Saves wait until the test ends them. */
    const slowly = () => { const saves: { rating: unknown; end: (failed?: boolean) => void }[] = [], rate = dashboard.rate.bind(dashboard); vi.spyOn(dashboard, 'rate').mockImplementation((id, rating) => new Promise((yes, no) => { saves.push({ rating, end: (failed) => { if (failed) no(new Error('no')); else rate(id, rating).then(yes, no) } }) })); return saves }
    const toFinished = async () => { over('a1', 'one'); start(); await sees('Finished (1)'); terminal.press('\r'); await sees('Enter close'); terminal.press(`${ESC}[B`); await sees('u good') }
    test('the same key takes it back', async () => {
      await toFinished(); const saves = slowly(); terminal.press('u'); await sees('Good', 'u take back'); terminal.press('u'); await gone('Good'); expect(saves.map((s) => s.rating)).toEqual(['up', null])
      // The first one arriving doesn't bring back what was taken back.
      saves[0]!.end(); await pause(200); expect(terminal.text).not.toContain('Good'); saves[1]!.end(); await pause(200); expect(terminal.text).toContain('u good')
    }, 30_000)
    test('a failed save goes back to the old rating, on the list and in the details', async () => {
      await toFinished(); const saves = slowly(); terminal.press('d'); await sees('Poor'); saves[0]!.end(); terminal.press('\r'); await sees('Rated poor', 'd take back')
      terminal.press('u'); await sees('Rated good'); saves[1]!.end(true); await sees('Rated poor', 'Could not save that change.', 'd take back'); terminal.press(ESC); await sees('Poor', 'd take back')
    }, 30_000)
  })
  describe('open details of a finished run', () => {
    const slowly = () => { const saves: ((failed?: boolean) => void)[] = [], rate = dashboard.rate.bind(dashboard); vi.spyOn(dashboard, 'rate').mockImplementation((id, rating) => new Promise((yes, no) => { saves.push((failed) => { if (failed) no(new Error('no')); else rate(id, rating).then(yes, no) }) })); return saves }
    const openIt = async () => { over('a1', 'one'); start(); await sees('Finished (1)'); terminal.press('\r'); await sees('Enter close'); terminal.press(`${ESC}[B`); await sees('u good'); terminal.press('\r'); await sees('All fixed', 'u good') }
    /** Given in another version, and already read here. */
    const elsewhere = async (rating: 'up' | 'down' | null) => { const read = vi.spyOn(dashboard, 'getDetails'); await new RatingStore(fake.dataDir).rate('a1', 'one', rating); await until(() => expect(read).toHaveBeenCalled()); await read.mock.results.at(-1)!.value; read.mockRestore() }
    test('follow a rating given and taken back in another version, and are not read again without one', async () => {
      await openIt(); await elsewhere('up'); await sees('Rated good', 'u take back'); await elsewhere('down'); await sees('Rated poor'); await elsewhere(null); await gone('Rated')
      const read = vi.spyOn(dashboard, 'getDetails'); await pause(2_300); expect(read).not.toHaveBeenCalled()
    }, 40_000)
    test('make up for one failed look a second later, and not for more', async () => {
      await openIt(); const real = dashboard.getDetails.bind(dashboard); let misses = 1; const read = vi.spyOn(dashboard, 'getDetails').mockImplementation((id, find) => (misses-- > 0 ? Promise.reject(new Error('no')) : real(id, find)))
      await new RatingStore(fake.dataDir).rate('a1', 'one', 'up'); await sees('Rated good'); expect(read).toHaveBeenCalledTimes(2)
      misses = 5; await new RatingStore(fake.dataDir).rate('a1', 'one', 'down'); await until(() => expect(read).toHaveBeenCalledTimes(4)); await pause(2_300); expect(read).toHaveBeenCalledTimes(4); expect(terminal.text).toContain('Rated good')
    }, 40_000)
    test('keep the own rating while it is being saved, and go to the one from the other version when that fails', async () => {
      await openIt(); const saves = slowly(); terminal.press('u'); await sees('Rated good'); await elsewhere('down'); await pause(50); expect(terminal.text).toContain('Rated good'); saves[0]!(true); await sees('Rated poor', 'Could not save that change.')
      terminal.press('u'); await sees('Rated good'); saves[1]!(); await pause(200); expect(terminal.text).toContain('Rated good'); await elsewhere('down'); await sees('Rated poor')
    }, 40_000)
  })
  test('feedback is dismissed and brought back', async () => {
    stuckAgent(); start(80, 24); await sees('f feedback (1)'); terminal.press('f'); await sees('failed 3 times'); terminal.press('x'); await sees('Dismissed: "Run the tests" failed 3 times.', 'Nothing to improve right now.', 'z undo')
    expect((await new SettingsStore(fake.dataDir).load()).dismissed).toHaveLength(1); terminal.press('z'); await sees('x dismiss'); expect((await new SettingsStore(fake.dataDir).load()).dismissed).toEqual([])
  }, 30_000)
  test('the offer closes for good', async () => {
    agent('a1', 'one'); start(); await sees('o hides this'); terminal.press('o'); await gone('o hides this'); expect((await new SettingsStore(fake.dataDir).load()).addonOfferClosed).toBe(true)
    await quit(); start(); await sees('one'); expect(terminal.text).not.toContain('o hides this')
  }, 30_000)
  test('a failed save says so, and nothing pretends to be saved', async () => {
    stuckAgent(); start(80, 24); await sees('f feedback (1)'); terminal.press('f'); await sees('x dismiss')
    vi.spyOn(dashboard, 'dismiss').mockRejectedValue(new Error('secret from a log')); terminal.press('x'); await sees('Could not save that change.', 'failed 3 times'); expect(terminal.text).not.toContain('z undo'); expect(terminal.output).not.toContain('secret')
    vi.spyOn(dashboard, 'changeSettings').mockRejectedValue(new Error('no')); terminal.press(ESC); await sees('o hides this'); expect(terminal.text).not.toContain('Could not save'); terminal.press('o'); await sees('Could not save that change.')
  }, 30_000)
  test('nothing about a hidden built-in agent is in the feedback or its count, until it is shown again', async () => {
    stuckAgent(); fake.meta('a1', { agentType: 'Explore', isBuiltIn: true }); start(80, 24); await sees('f feedback (1)'); const elsewhere = new SettingsStore(fake.dataDir)
    await elsewhere.change({ hideBuiltIn: true }); await gone('feedback (1)'); terminal.press('f'); await sees('Nothing to improve right now.'); await elsewhere.change({ hideBuiltIn: false }); await sees('failed 3 times')
  }, 30_000)
  test('what another copy changes shows up here', async () => {
    fake.meta('b1', { agentType: 'Explore', isBuiltIn: true }); fake.add(fake.log('b1'), user('go')); agent('a1', 'one', says('m1', { output: 5_000 })); start(); await sees('Explore', 'one')
    await new SettingsStore(fake.dataDir).change({ hideBuiltIn: true, tokenLimit: 100, addonOfferClosed: true }); await gone('Explore'); await sees('Over your 100 limit'); expect(terminal.text).not.toContain('o hides this')
  }, 30_000)
})

describe('the mouse', () => {
  const report = (button: number, x: number, y: number, end = 'M') => `${ESC}[<${button};${x + 1};${y + 1}${end}`
  /** Where a text stands. */
  const placeOf = (part: string): [x: number, y: number] => { const y = terminal.lines.findIndex((l) => l.includes(part)); expect(y).toBeGreaterThanOrEqual(0); return [terminal.lines[y]!.indexOf(part), y] }
  const two = async (...size: number[]) => { agent('a1', 'agent-one'); await pause(5); agent('a2', 'agent-two'); start(...size); await sees('agent-one', 'agent-two', 'or click') }
  const onCards = () => sees('Enter details')
  const inside = (name: string) => until(() => { for (const part of ['Esc back', 'Nothing yet.', name]) expect(terminal.text).toContain(part); expect(terminal.text).not.toContain(name === 'agent-one' ? 'agent-two' : 'agent-one') })

  test('a click on a mascot opens its details, and one on "Esc back" goes back', async () => {
    await two(80, 24); const [x, y] = placeOf('agent-one')
    // The mascot stands left of the name.
    for (const [dx, dy] of [[-8, 1], [-13, -1], [0, 0], [3, 3]] as const) { terminal.clickAt(x + dx, y + dy); await inside('agent-one'); terminal.click('Esc back', 3); await onCards() }
    terminal.click('agent-two'); await inside('agent-two')
  }, 30_000)
  test('other buttons, held keys, releases and drags do nothing', async () => {
    await two(); const [x, y] = placeOf('agent-two'), before = terminal.text
    for (const button of [1, 2, 4, 8, 16, 28, 32, 35, 66, 128]) terminal.press(report(button, x, y)); terminal.press(report(0, x, y, 'm')); terminal.clickAt(38, 5); terminal.clickAt(2, 0); terminal.clickAt(999_999, 999_999)
    await pause(200); expect(terminal.text.replace(/\d+s/g, '')).toBe(before.replace(/\d+s/g, '')); terminal.click('agent-two'); await inside('agent-two')
  }, 30_000)
  test('the wheel moves by one line for each notch', async () => {
    for (let i = 0; i < 30; i++) agent(`b${i}`); start(80, 24); await sees('Running 30'); const chosen = () => terminal.lines.findIndex((l) => l.startsWith('>')), first = chosen()
    terminal.press(report(65, 5, 5).repeat(3)); await until(() => expect(chosen()).toBe(first + 3)); terminal.press(report(64, 5, 5)); await until(() => expect(chosen()).toBe(first + 2))
  }, 30_000)
  test('a rating by mouse alone', async () => {
    over('a1', 'agent-one'); start(); await sees('Finished (1)'); terminal.click('Finished (1)'); await sees('Enter close'); terminal.click('agent-one'); await sees('All fixed', 'u good'); terminal.click('u good'); await sees('Rated good', 'u take back'); terminal.click('Esc back'); await sees('Good')
  }, 30_000)
  test('reports in pieces and between keys', async () => {
    await two(80, 24); const [x, y] = placeOf('agent-one'), click = report(0, x, y)
    for (let i = 1; i < click.length; i++) { terminal.press(click.slice(0, i)); await pause(1); terminal.press(click.slice(i)); await inside('agent-one'); terminal.press(ESC); await onCards() }
    // All at once: into the feedback and back, open the card, go back, and to the feedback again.
    terminal.press(`ff${click}${report(0, x, y, 'm')}`); await inside('agent-one'); terminal.press(`${report(0, 1, 23)}${ESC}[Bf`); await sees('Nothing to improve right now.')
  }, 60_000)
  test('Escape right before a report still counts', async () => {
    await two(80, 24); terminal.press('f'); await sees('Nothing to improve right now.'); terminal.press(`${ESC}${report(0, 70, 12)}`); await onCards()
  }, 30_000)
  test('a report in a pasted text is text', async () => {
    await two(80, 24); const [x, y] = placeOf('agent-one'); terminal.press(`${ESC}[200~a${report(0, x, y)}${report(0, ...placeOf('q quit'))}b${ESC}[201~`); await pause(150); await onCards(); expect(terminal.raw).toEqual([true]); terminal.click('agent-one'); await inside('agent-one')
  }, 30_000)
  test('a report that never ends swallows no key', async () => {
    await two(80, 24); terminal.press(`${ESC}[<0;1`); terminal.press('f'); await sees('Nothing to improve right now.'); terminal.press(`${ESC}[<0;${'9'.repeat(50_000)}`); terminal.press(ESC); await onCards()
    terminal.press(`${ESC}[<0;5;`); terminal.press('\x03'); await running; running = undefined; expect(terminal.raw).toEqual([true, false])
  }, 30_000)
  test('a click counts for what is on the screen while the terminal is slow to read', async () => {
    await two(); const [x, y] = placeOf('agent-two'), slow = (value: boolean) => Object.defineProperty(terminal.stdout, 'writableNeedDrain', { value, configurable: true }), read = vi.spyOn(dashboard, 'getDetails')
    slow(true); terminal.press('\r'); await until(() => expect(read).toHaveBeenLastCalledWith('a1', [])); terminal.clickAt(x, y); await until(() => expect(read).toHaveBeenLastCalledWith('a2', []))
    // After a resize nobody knows what stands where until it is drawn again.
    slow(false); terminal.stdout.emit('drain'); await sees('Esc back'); terminal.press(ESC); await onCards(); slow(true); read.mockClear(); terminal.resize(80, 24); terminal.clickAt(x, y); await pause(100); expect(read).not.toHaveBeenCalled()
    slow(false); terminal.stdout.emit('drain'); await gone('Feedback'); await sees('agent-two', 'q quit'); terminal.click('agent-two'); await until(() => expect(read).toHaveBeenLastCalledWith('a2', []))
  }, 30_000)
  describe('a double click', () => {
    /** Time as the app sees it goes on only when the test says so. */
    const clock = () => { let now = performance.now(); vi.spyOn(performance, 'now').mockImplementation(() => now); return (ms: number) => { now += ms } }
    const clicks = (...places: [x: number, y: number][]) => terminal.press(places.map(([x, y]) => report(0, x, y) + report(0, x, y, 'm')).join(''))
    const settled = () => pause(150)
    const failing = (id: string) => ({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } })
    const toFold = async () => { over('a1', 'agent-one'); start(); await sees('Finished (1)', 'or click'); return placeOf('Finished (1)') }
    test('on a card opens it once', async () => { await two(); clock(); const read = vi.spyOn(dashboard, 'getDetails'), at = placeOf('agent-two'); clicks(at, at); await inside('agent-two'); expect(read).toHaveBeenCalledOnce() }, 30_000)
    test('on "Esc back" goes back once', async () => {
      agent('a1', 'agent-one'); start(); await sees('or click'); terminal.press('\r'); await sees('Nothing yet.'); clock(); const at = placeOf('Esc back'); clicks(at, at); await onCards(); await settled(); expect(terminal.text).toContain('Enter details')
    }, 30_000)
    test('on a list of finished runs opens it, and after 400 ms closes it', async () => {
      const at = await toFold(), pass = clock(); clicks(at, [at[0] + 1, at[1]]); await sees('Enter close'); await settled(); expect(terminal.text).toContain('Enter close')
      // The click that was ignored doesn't start the time again.
      pass(399); clicks(at); await settled(); expect(terminal.text).toContain('Enter close'); pass(2); clicks(at); await sees('Enter open')
    }, 30_000)
    test('on "u good" rates once', async () => {
      const at = await toFold(); clicks(at); await sees('agent-one'); terminal.press(`${ESC}[B`); await sees('u good'); clock(); const rate = vi.spyOn(dashboard, 'rate'), good = placeOf('u good'); clicks(good, good); await sees('Good', 'u take back'); await settled(); expect(rate.mock.calls).toEqual([['a1', 'up']])
    }, 30_000)
    test('on "x dismiss" dismisses one', async () => {
      for (const id of ['a1', 'a2', 'a3']) agent(id, id, ...['m1', 'm2', 'm3'].flatMap((m) => [says(`${id}${m}`, { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }), failing(`t-${id}${m}`)]))
      start(80, 30); await sees('f feedback (3)'); terminal.press('f'); await sees('x dismiss'); clock(); const dismiss = vi.spyOn(dashboard, 'dismiss'), at = placeOf('x dismiss'); clicks(at, at); await sees('Dismissed:'); await settled(); expect(dismiss).toHaveBeenCalledOnce()
    }, 30_000)
    test('is none at another place, after a key or after the wheel', async () => {
      const [x, y] = await toFold(); clock(); const closed = async () => { await sees('Enter open'); terminal.press(`${ESC}[H`) }
      clicks([x, y], [x + 2, y]); await settled(); await closed()
      for (const between of ['z', report(64, x, y), ESC]) { terminal.press(`${report(0, x, y)}${between}${report(0, x, y)}`); await settled(); await closed() }
      clicks([x, y], [x, y + 1]); await sees('All fixed')
    }, 30_000)
    test('on "PgDn" scrolls twice, but not after a click on something else', async () => {
      agent('a1', 'agent-one', ...Array.from({ length: 90 }, (_, i) => says(`x${i}`, { tool: 'Read', input: { file_path: `/w/f${i}.ts` } })), says('h', { tool: 'SubagentHandback', input: { message: 'All fixed' } }))
      start(80, 24); await sees('Finished (1)'); terminal.press(`\r${ESC}[B\r`); await sees('All fixed', 'PgDn'); const top = terminal.text; clock()
      terminal.press(`${ESC}[6~`); await until(() => expect(terminal.text).not.toBe(top)); const once = terminal.text; terminal.press(`${ESC}[6~`); await until(() => expect(terminal.text).not.toBe(once)); const twice = terminal.text
      terminal.press(`${ESC}[H`); await until(() => expect(terminal.text).toBe(top)); const at = placeOf('PgDn'); clicks(at, at); await until(() => expect(terminal.text).toBe(twice))
      // On the list something else stands there.
      terminal.press(ESC); await onCards(); clicks(at); await sees('All fixed', 'PgDn'); clicks(at); await settled(); expect(terminal.text).toBe(top)
    }, 30_000)
  })
  test('an unfinished report in the older form lets go of the keys after a moment', async () => {
    await two(80, 24); let now = performance.now(); vi.spyOn(performance, 'now').mockImplementation(() => now)
    terminal.press(`${ESC}[M F!`); await pause(50); expect(terminal.text).toContain('Enter details'); for (const start of [`${ESC}[M`, `${ESC}[M ,`]) { terminal.press(start); await pause(50); now += 101; terminal.press('f'); await sees('Nothing to improve right now.'); terminal.press('f'); await onCards() }
  }, 30_000)
  test('switched off, nothing is asked of the terminal and nothing says that a click works', async () => {
    agent('a1', 'agent-one'); start(80, 24, false); await sees('Enter details'); expect(terminal.reportsClicks).toBe(false); expect(terminal.text).not.toContain('click')
    terminal.click('agent-one'); await pause(100); await onCards(); await quit(); expect(terminal.output).not.toMatch(/\?100[06]/); expect(terminal.output.endsWith(RESTORED.slice(CLICKS_OFF.length))).toBe(true)
  }, 30_000)
})

describe('drawing', () => {
  test('writes only the lines that changed', async () => {
    agent('a1', 'one'); await pause(5); agent('a2', 'two'); start(); await sees('Enter details')
    const before = terminal.written.length; terminal.press(`${ESC}[C`)
    // The two cards stand beside each other, so only their eight lines change. The clocks may write a line of their own.
    await until(() => expect(terminal.written.slice(before).map((w) => [...w.matchAll(/\x1b\[(\d+);1H/g)].map((m) => Number(m[1])))).toContainEqual([4, 5, 6, 7, 8, 9, 10, 11]))
    for (const write of terminal.written.slice(1)) expect(write.startsWith('\x1b[?2026h') && write.endsWith('\x1b[?2026l')).toBe(true)
  }, 30_000)
  test('writes nothing while nothing changes', async () => {
    over('a1', 'one'); start(); await sees('Finished (1)')
    // Something may still be read at first. After that two seconds go by without a write.
    await vi.waitFor(async () => { const before = terminal.written.length; await pause(2_300); expect(terminal.written.length).toBe(before) }, { timeout: 25_000, interval: 5 })
  }, 30_000)
  test('a full line keeps its last column', async () => {
    agent('a1', 'one'); for (let i = 0; i < 9; i++) agent(`b${i}`); start(80, 24); await sees('one', 'b8'); expect(terminal.text).not.toContain('╭')
    terminal.resize(59, 24); await until(() => expect(terminal.lines.filter((l) => /\ds$/.test(l) && l.length === 59)).toHaveLength(10)); await pause(1_200); expect(terminal.lines.filter((l) => /\ds$/.test(l) && l.length === 59)).toHaveLength(10)
  }, 30_000)
  test('a resize leaves nothing behind', async () => {
    agent('a1', 'one'); start(); await sees('Feedback'); terminal.resize(80, 24); await until(() => { expect(terminal.text).not.toContain('Feedback'); expect(terminal.lines.filter((l) => l.includes('Running 1'))).toHaveLength(1) })
    terminal.resize(20, 5); await until(() => expect(terminal.text.trim()).toBe('Make this window la…')); terminal.resize(1, 1); terminal.resize(120, 40); await sees('Feedback', 'one')
  }, 30_000)
  test('a terminal that does not know its size gets the usual one', async () => { agent('a1', 'one'); start(80, 24); await sees('one'); terminal.resize(120, 40); await sees('Feedback'); Object.assign(terminal.stdout, { columns: 0, rows: 0 }); terminal.stdout.emit('resize'); await until(() => { expect(terminal.text).toContain('one'); expect(terminal.text).not.toContain('Feedback') }) }, 30_000)
  test('hostile names and emoji do no harm', async () => {
    agent('a1', 'a\x1b]0;title\x07\x1b[2Jb\x9b2J'); agent('a2', '👨‍👩‍👧🇮🇹🦊'); agent('a3', '翻译助手'); start(); await sees('Running 3')
    expect(terminal.output).not.toMatch(/\x1b\]|\x1bP|\x9b|\x9d|\x07|\x1b\[2J/); for (const part of ['ab ', '👨IT🦊', '翻译助手']) expect(terminal.text).toContain(part)
    // Three cards, and each border is in its place whatever the name.
    for (const [x, y] of [[0, 3], [39, 3], [0, 11]] as const) for (let i = 0; i < 8; i++) for (const at of [x, x + 37]) expect('╔║╚╗╝╭│╰╮╯').toContain(terminal.signAt(at, y + i))
  }, 30_000)
  test('waits for a terminal that is slow to read', async () => {
    agent('a1', 'one'); start(); await sees('one')
    Object.defineProperty(terminal.stdout, 'writableNeedDrain', { value: true, configurable: true }); const before = terminal.written.length; terminal.press('f'); terminal.press('\r'); await pause(200); expect(terminal.written.length).toBe(before)
    Object.defineProperty(terminal.stdout, 'writableNeedDrain', { value: false, configurable: true }); terminal.stdout.emit('drain'); await until(() => expect(terminal.written.length).toBeGreaterThan(before))
  }, 30_000)
})

describe('the end', () => {
  const listeners = () => [...SIGNALS, 'uncaughtException', 'exit'].map((name) => process.listenerCount(name))
  const isRestored = async () => { expect(terminal.output.endsWith(RESTORED)).toBe(true); expect(terminal.raw).toEqual([true, false]); expect(terminal.output.split('\x1b[?25l')).toHaveLength(2); expect(terminal.output.split(CLICKS_ON)).toHaveLength(2); await until(() => expect(terminal.reportsClicks).toBe(false)) }
  const ways: [string, () => void][] = [
    ['q', () => terminal.press('q')], ['a click on "q quit"', () => terminal.click('q quit')], ['Ctrl+C', () => terminal.press('\x03')], ...SIGNALS.map((s): [string, () => void] => [s, () => { process.emit(s) }]),
    ['a closed window', () => { terminal.stdin.push(null) }], ['a window that can no longer be written to', () => { terminal.stdout.emit('error', new Error('EIO')) }],
  ]
  test.each(ways)('%s gives the terminal back', async (_name, end) => {
    agent('a1', 'one'); const before = listeners(); start(); await sees('one'); expect(terminal.onSecondScreen).toBe(true); await until(() => expect(terminal.reportsClicks).toBe(true)); expect(terminal.raw).toEqual([true]); const stop = vi.spyOn(dashboard, 'stop')
    end(); await running; running = undefined; await isRestored(); expect(stop).toHaveBeenCalledOnce(); expect(listeners()).toEqual(before)
    const { length } = terminal.written; agent('a2', 'too-late'); terminal.stdout.emit('resize'); await pause(1_300); expect(terminal.written).toHaveLength(length)
  }, 30_000)
  test('so does an error, which is passed on', async () => {
    agent('a1', 'one'); start(); await sees('one'); const wrong = new Error('broken'); vi.spyOn(dashboard, 'getDetails').mockImplementation(() => { throw wrong })
    terminal.press('\r'); await expect(running).rejects.toBe(wrong); running = undefined; await isRestored()
  }, 30_000)
  test('and an error while drawing', async () => {
    agent('a1', 'one'); start(); await sees('one'); Object.defineProperty(terminal.stdout, 'getColorDepth', { value: () => { throw new Error('broken') } }); await expect(running).rejects.toThrow('broken'); running = undefined; await isRestored()
  }, 30_000)
  test('and one in the very first drawing, after which nothing is started', async () => {
    terminal = new FakeTerminal(); Object.assign(terminal.stdout, { getColorDepth: () => { throw new Error('broken') } }); dashboard = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
    const begin = vi.spyOn(dashboard, 'start'), timer = vi.spyOn(globalThis, 'setInterval')
    await expect(runTerminal({ stdin: terminal.stdin, stdout: terminal.stdout, dashboard, still: true, mouse: true })).rejects.toThrow('broken'); await isRestored(); expect(begin).not.toHaveBeenCalled(); expect(timer).not.toHaveBeenCalled()
  })
  test('and one at the start', async () => {
    vi.spyOn(Dashboard.prototype, 'start').mockRejectedValue(new Error('broken')); start(); await expect(running).rejects.toThrow('broken'); running = undefined; await isRestored()
  })
  test('the cursor comes back even when the other step fails', async () => {
    agent('a1', 'one'); start(); await sees('one'); Object.assign(terminal.stdin, { setRawMode: () => { throw new Error('EIO') } }); await quit(); expect(terminal.output.endsWith(RESTORED)).toBe(true)
  }, 30_000)
  test('and an error after a click', async () => {
    agent('a1', 'one'); start(); await sees('one'); const wrong = new Error('broken'); vi.spyOn(dashboard, 'getDetails').mockImplementation(() => { throw wrong })
    terminal.click('one'); await expect(running).rejects.toBe(wrong); running = undefined; await isRestored()
  }, 30_000)
  test('and a terminal that takes no keys', async () => {
    terminal = new FakeTerminal(); Object.assign(terminal.stdin, { setRawMode: (on: boolean) => { terminal.raw.push(on); if (on) throw new Error('EIO') } }); dashboard = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
    await expect(runTerminal({ stdin: terminal.stdin, stdout: terminal.stdout, dashboard, still: true, mouse: true })).rejects.toThrow('EIO'); await isRestored()
  })
  describe('after a click on "q quit"', () => {
    const release = '\x1b[<0;40;24m', keysHeard = () => terminal.stdin.listenerCount('keypress')
    const pressed = async () => {
      agent('a1', 'one'); start(); await sees('one', 'q quit'); const y = terminal.lines.findIndex((l) => l.includes('q quit')); terminal.press(`\x1b[<0;${terminal.lines[y]!.indexOf('q quit') + 1};${y + 1}M`)
      // The screen is back at once, but what comes in doesn't reach the shell yet.
      await until(() => expect(terminal.output.endsWith(RESTORED)).toBe(true)); expect(terminal.raw).toEqual([true])
    }
    test('the release is still read', async () => {
      const wait = vi.spyOn(globalThis, 'setTimeout'); await pressed(); const { length } = terminal.written; terminal.press('\rf'); terminal.press(release.slice(0, 5)); await pause(5); expect(terminal.raw).toEqual([true]); expect(wait).toHaveBeenCalledWith(expect.any(Function), 250)
      terminal.press(release.slice(5)); await running; running = undefined; await isRestored(); expect(terminal.written).toHaveLength(length); expect(keysHeard()).toBe(0)
    }, 30_000)
    test('one that never comes does not keep the app', async () => { const before = listeners(); await pressed(); await running; running = undefined; await isRestored(); expect(listeners()).toEqual(before); expect(keysHeard()).toBe(0) }, 30_000)
    test.each<[string, () => void]>([['a signal', () => { process.emit('SIGTERM') }], ['a closed window', () => { terminal.stdin.push(null) }], ['a window that can no longer be written to', () => { terminal.stdout.emit('error', new Error('EIO')) }]])('%s ends it at once', async (_name, end) => {
      await pressed(); end(); await until(() => expect(terminal.raw).toEqual([true, false])); await running; running = undefined; await isRestored()
    }, 30_000)
    test('an error does too, and is passed on', async () => { const before = process.listeners('uncaughtException'); await pressed(); const wrong = new Error('broken'); for (const heard of process.listeners('uncaughtException')) if (!before.includes(heard)) heard(wrong, 'uncaughtException'); await expect(running).rejects.toBe(wrong); running = undefined; await isRestored() }, 30_000)
  })
  test.each([['q', 'q'], ['Ctrl+C', '\x03']])('%s waits for nothing', async (_name, key) => { agent('a1', 'one'); start(); await sees('one'); const wait = vi.spyOn(globalThis, 'setTimeout'); terminal.press(key); await running; running = undefined; await isRestored(); expect(wait).not.toHaveBeenCalledWith(expect.any(Function), 250) }, 30_000)
  test('quitting at once, before the logs are read', async () => { agent('a1', 'one'); start(); await quit(); await isRestored() })
})
