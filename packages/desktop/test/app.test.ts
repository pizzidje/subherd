import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { _electron, type ElectronApplication, type Locator, type Page } from 'playwright'
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { RatingStore } from '../../engine/src/ratings.js'
import { FakeClaude, noted, says, user } from '../../engine/test/fake-claude.js'
import { everythingIn } from '../../engine/test/helpers.js'
import { ORDINARY, SIZE, writeHostile, writeOrdinary } from '../../engine/test/hostile-logs.js'
import { claudeWithPlugins, TROUBLE, type, typeAsShown } from '../../host/test/fake-command.js'
import { connectionsOf, reachesOut } from '../../../scripts/try-installed.mjs'

const desktop = join(import.meta.dirname, '..')
const behind = createRequire(import.meta.url).resolve('../../host/test/behind.cjs'), { wanted } = createRequire(import.meta.url)(behind) as { wanted: boolean }
let fake: FakeClaude, app: ElectronApplication, page: Page

const options = (dataDir = fake.dataDir, first: string[] = []) => ({
  args: [...[...(wanted ? [behind] : []), ...first].flatMap((file) => ['-r', file]), '--use-mock-keychain', desktop],
  env: { ...process.env as Record<string, string>, CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: dataDir, SUBHERD_BACKGROUND: '1' },
})

beforeAll(() => { execFileSync(process.execPath, [join(desktop, 'build.mjs')], { stdio: 'pipe' }) }, 60_000)
beforeEach(async () => {
  fake = new FakeClaude()
  fake.meta('a1', { agentType: 'first-agent' }); fake.add(fake.log('a1'), user('go'), says('m1', { tool: 'Bash', input: { command: 'npm test' } }))
  app = await _electron.launch(options())
  page = await app.firstWindow()
}, 30_000)
// Under load Electron alone can need long to end, after everything of the app has. One that never ends still fails.
afterEach(async () => { await app.close(); fake.remove() }, 90_000)

/** Waits for a part of the page. When it doesn't come, the error tells what was there instead, on the screen and in the data folder. */
const comes = (part: Locator, timeout = 8_000) => part.first().waitFor({ timeout }).catch(async (error: Error) => {
  const screen = await page.locator('body').innerText({ timeout: 2_000 }).catch((e: Error) => `(${e.message})`), files = existsSync(fake.dataDir) ? readdirSync(fake.dataDir).join(', ') : '(none)'
  throw new Error(`${error.message}\nOn the screen instead:\n${screen}\nIn the data folder: ${files}`)
})
const sees = (text: string | RegExp, timeout?: number) => comes(page.getByText(text), timeout)
const killEngine = () => app.evaluate(({ app }) => {
  const pid = app.getAppMetrics().find((m) => m.name === 'dashboard-engine')?.pid
  if (pid) process.kill(pid, 'SIGKILL')
  return Boolean(pid)
})

test('shows agents from the logs, and new ones as they start', async () => {
  await sees('first-agent')
  fake.meta('a2', { agentType: 'second-agent' }); fake.add(fake.log('a2'), user('go'))
  await sees('second-agent', 4_000)
}, 30_000)

test('Electron itself reaches nothing either, also where the rules for the page do not count', async () => {
  await sees('first-agent')
  let asked = 0; const server = createServer((_request, answer) => { asked++; answer.end('here') }); server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  try {
    const got = await app.evaluate(({ session }, port) => Promise.all(['localhost', '127.0.0.1'].map((host) => session.fromPartition('another').fetch(`http://${host}:${port}/`).then(() => 'reached', () => 'refused'))), port)
    expect(got).toEqual(['refused', 'refused']); expect(asked).toBe(0)
  } finally { server.close() }
  // On Linux, Electron fetches a list of words from Google for each language that it checks.
  expect(await app.evaluate(({ session }) => session.defaultSession.isSpellCheckerEnabled())).toBe(false)
  if (process.platform !== 'darwin') expect(await app.evaluate(({ session }) => session.defaultSession.getSpellCheckerLanguages())).toEqual([])
}, 30_000)

test.skipIf(process.platform === 'win32')('no connection leaves the computer in the first seconds after the first start', async () => {
  const pids = () => app.evaluate(({ app }) => app.getAppMetrics().map((m) => m.pid)), out = new Set<string>()
  for (const end = Date.now() + 6_000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) for (const c of (await connectionsOf(await pids())).filter(reachesOut)) out.add(`${c.from} to ${c.to || 'anybody'}`)
  await sees('first-agent'); expect([...out]).toEqual([]); expect(existsSync(join(fake.dataDir, 'desktop', 'Dictionaries')) ? readdirSync(join(fake.dataDir, 'desktop', 'Dictionaries')) : []).toEqual([])
}, 30_000)

test('the page is cut off from the computer and the internet', async () => {
  await sees('first-agent')
  const page_ = await page.evaluate(async () => ({
    globals: [typeof (globalThis as Record<string, unknown>).require, typeof (globalThis as Record<string, unknown>).process],
    bridge: Object.keys(window.dashboard).sort(),
    fetched: await fetch('https://example.com').then(() => 'reached', () => 'refused'),
    opened: window.open('https://example.com') === null,
  }))
  expect(page_).toEqual({ globals: ['undefined', 'undefined'], bridge: ['addonCommand', 'changeSettings', 'dismiss', 'getDetails', 'getHistory', 'getLessons', 'notifies', 'onAddonProblem', 'onBoard', 'onConnection', 'onOpenRun', 'onOpenSettings', 'onSettings', 'platform', 'rate', 'removeCommand', 'retry', 'typeIn', 'version'], fetched: 'refused', opened: true })
  const before = page.url()
  await page.evaluate(() => { location.href = 'https://example.com' }); await new Promise((r) => setTimeout(r, 500))
  expect(page.url()).toBe(before); expect(app.windows()).toHaveLength(1)
  // The page's own rules already refuse this, so check that the app would refuse it too.
  expect(await app.evaluate(({ session }) => session.defaultSession.fetch('https://example.com').then(() => 'reached', () => 'refused'))).toBe('refused')
}, 30_000)

test('files outside the screens folder are not served', async () => {
  await sees('first-agent')
  const got = await page.evaluate(() => Promise.all(['/../main.js', '/%2e%2e/main.js', '/..%2fmain.js', '/nope'].map((p) => fetch(p).then((r) => r.status))))
  expect(got).toEqual([404, 404, 404, 404])
}, 30_000)

test('a crash of the engine is shown and repaired', async () => {
  await sees('first-agent')
  expect(await killEngine()).toBe(true)
  await sees('Reconnecting')
  await page.getByText('Reconnecting').waitFor({ state: 'detached', timeout: 8_000 })
  fake.meta('a2', { agentType: 'second-agent' }); fake.add(fake.log('a2'), user('go')); await sees('second-agent')
}, 30_000)

test('after three crashes it stops trying and offers a button', async () => {
  await sees('first-agent')
  for (let i = 0; i < 3; i++) {
    await expect.poll(killEngine, { timeout: 8_000 }).toBe(true)
    if (i < 2) { await sees('Reconnecting'); await page.getByText('Reconnecting').waitFor({ state: 'detached', timeout: 8_000 }) }
  }
  await sees('The dashboard stopped reading your logs')
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByText('The dashboard stopped reading your logs').waitFor({ state: 'detached', timeout: 8_000 })
  await sees('first-agent')
}, 60_000)

test('a hidden window gets nothing, and catches up when shown', async () => {
  const isVisible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible())
  // The page can have its text a moment before the app shows the window for the first time. Hidden before that, it would come back.
  await sees('first-agent'); await expect.poll(isVisible, { timeout: 8_000 }).toBe(true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide())
  fake.meta('a2', { agentType: 'second-agent' }); fake.add(fake.log('a2'), user('go')); await new Promise((r) => setTimeout(r, 1_500))
  expect(await isVisible()).toBe(false); expect(await page.getByText('second-agent').count()).toBe(0)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.showInactive())
  await sees('second-agent', 2_000)
}, 30_000)

test('the window, its page and the menu have the name of the app, and Electron keeps its own files in the data folder', async () => {
  await sees('first-agent')
  expect(await app.evaluate(({ app, BrowserWindow, Menu }) => ({ name: app.getName(), window: BrowserWindow.getAllWindows()[0]!.getTitle(), menu: Menu.getApplicationMenu()!.items[0]!.label, files: app.getPath('userData') })))
    .toEqual({ name: 'Subherd', window: 'Subherd', menu: process.platform === 'darwin' ? 'Subherd' : 'File', files: join(fake.dataDir, 'desktop') })
  expect(await page.title()).toBe('Subherd')
}, 30_000)
test('a second start leaves the first one running and ends itself', async () => {
  await sees('first-agent')
  const { args, env } = options()
  const second = spawn(createRequire(import.meta.url)('electron') as unknown as string, args, { env, stdio: 'ignore' })
  const [code] = await once(second, 'exit') as [number]
  expect(code).toBe(0); expect(app.windows()).toHaveLength(1); await sees('first-agent')
}, 30_000)

test("Claude Code's own folder as the data folder is refused before anything is written, and no window opens", async () => {
  await sees('first-agent'); writeFileSync(join(fake.claudeDir, 'settings.json'), '{"env":{"KEY":"made up"}}'); const before = everythingIn(fake.claudeDir)
  for (const folder of [fake.claudeDir, join(fake.claudeDir, 'x')]) {
    const { args, env } = options(folder), child = spawn(createRequire(import.meta.url)('electron') as unknown as string, args, { env, stdio: ['ignore', 'ignore', 'pipe'] }); let said = ''; child.stderr!.on('data', (d) => { said += d })
    try { const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(8_000) }) as [number]; expect(code).toBe(1) } finally { child.kill('SIGKILL') }
    expect(said).toContain("Subherd can't start, because its data folder is Claude Code's own folder, or is in it or around it: set SUBHERD_HOME to another folder.")
  }
  expect(everythingIn(fake.claudeDir)).toEqual(before)
}, 40_000)

/** The question about the limit comes once, above the agents. With it the page can need a scroll bar, which takes room on most computers. */
const answersQuestion = async () => { await page.getByRole('button', { name: 'No limit' }).click(); await page.getByRole('region', { name: 'Token limit' }).waitFor({ state: 'detached' }) }
test('12 running agents are in full view without scrolling, even with the add-on offer', async () => {
  for (let i = 2; i <= 12; i++) { fake.meta(`a${i}`, { agentType: `agent-${i}` }); fake.add(fake.log(`a${i}`), user('go')) }
  await expect.poll(() => page.locator('.card').count(), { timeout: 8_000 }).toBe(12)
  await sees('Show real percentages')
  await answersQuestion()
  // The size the app asks for, also on a screen that is smaller.
  await page.setViewportSize({ width: 1300, height: 800 })
  const { window, hidden, small } = await page.evaluate(() => {
    const m = document.querySelector('main')!
    return { window: [innerWidth, innerHeight], hidden: [...document.querySelectorAll('.card')].filter((c) => c.getBoundingClientRect().bottom > m.getBoundingClientRect().bottom).length, small: document.querySelectorAll('.card.small').length }
  })
  expect(window).toEqual([1300, 800]); expect(hidden).toBe(0); expect(small).toBe(0)
}, 30_000)
test('the note of a long step stays on one line in the narrowest card', async () => {
  const at = Date.now() - 12 * 60_000
  fake.meta('a1', { agentType: 'first-agent' }); fake.add(fake.log('b1'), user('go', at), says('m2', { tool: 'Bash', input: { command: 'npm test' }, at })); fake.meta('b1', { agentType: 'waiting-agent' })
  await sees('waiting-agent'); await answersQuestion(); await page.setViewportSize({ width: 64 + 192 + 5 * 184 + 4 * 12 + 40, height: 700 })
  const note = await page.locator('.card[data-status="long-step"]').evaluate((card) => {
    const n = card.querySelector<HTMLElement>('.notes')!
    return { text: n.textContent, card: Math.round(card.getBoundingClientRect().width), lines: Math.round(n.offsetHeight / parseFloat(getComputedStyle(n).lineHeight)), cut: n.scrollWidth > n.clientWidth }
  })
  expect(note).toEqual({ text: 'may be waiting for you or stuck', card: 184, lines: 1, cut: false })
}, 30_000)
test('nothing is drawn over the percentage', async () => {
  fake.meta('p1', { agentType: 'planner' }); fake.add(fake.log('p1'), user('go'), says('m3', { text: '[[plan]] Read | Build\n[[step 2/2]] Build' }))
  await sees('50%')
  const top = await page.locator('.percent').evaluate((percent) => {
    // Lift the mascot over the number, then ask what is in front there.
    const { left, top, width, height } = percent.getBoundingClientRect(), stage = percent.closest('.stage')!, mascot = stage.querySelector<HTMLElement>('.mascot')!
    mascot.style.marginBottom = `${mascot.getBoundingClientRect().top - top}px`
    return document.elementFromPoint(left + width / 2, top + height / 2)?.className
  })
  expect(top).toBe('percent')
}, 30_000)
test('details open and close with the keyboard alone, and follow the work', async () => {
  await sees('first-agent'); await page.locator('.card').first().focus(); await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog'); await dialog.getByText('npm').first().waitFor({ timeout: 4_000 })
  fake.add(fake.log('a1'), says('m9', { text: 'Now the hard part.', tool: 'Bash', input: { command: 'x', description: 'Run the slow tests' } }))
  await dialog.getByText('Now the hard part.').waitFor({ timeout: 4_000 }); await dialog.getByText('Run the slow tests').first().waitFor({ timeout: 4_000 })
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog'))).toBe(true) }
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' })
  expect(await page.evaluate(() => document.activeElement?.className)).toBe('card')
}, 30_000)
test('settings are saved, used at once and still there after a restart', async () => {
  await sees('first-agent'); await sees('Show real percentages'); const offered = await page.evaluate(() => window.dashboard.addonCommand)
  expect(offered).toMatch(/^claude plugin marketplace add .+(\n| && )claude plugin install /); expect(offered).toContain(join(fake.dataDir, 'addon')); expect(offered).not.toMatch(/npm/); expect(offered).not.toContain(join(desktop, '../..')); await sees(process.platform === 'win32' ? 'run this in PowerShell:' : 'run this in a terminal:')
  const [one, two] = await page.locator('.command code').first().evaluate((e) => {
    const command = e.textContent, heights = ['first', 'first\nsecond'].map((t) => { e.textContent = t; return e.getBoundingClientRect().height }); e.textContent = command; return heights
  }); expect(two).toBeGreaterThan(one!) // Windows needs two commands
  // Asks for the permission instead of copying, so the test leaves the clipboard alone.
  const allowed = (name: string) => page.evaluate((name) => navigator.permissions.query({ name: name as PermissionName }).then((p) => p.state), name)
  expect([await allowed('clipboard-write'), await allowed('clipboard-read'), await allowed('geolocation')]).toEqual(['granted', 'denied', 'denied'])
  await page.getByRole('button', { name: 'Settings' }).click(); const limit = page.getByLabel('Token limit for one run'); await limit.fill('1'); await limit.press('Enter')
  await page.getByRole('button', { name: 'Agents' }).click(); await sees('Over your 1 limit', 4_000)
  await app.close(); app = await _electron.launch(options()); page = await app.firstWindow(); await sees('Over your 1 limit')
}, 40_000)
test('the menu opens the settings, over whatever is open', async () => {
  await page.locator('[data-run="a1"]').click(); await comes(page.getByRole('dialog'))
  expect(await app.evaluate(({ Menu }) => { const item = Menu.getApplicationMenu()!.getMenuItemById('settings')!; item.click(); return item.accelerator })).toBe('CommandOrControl+,')
  await comes(page.getByLabel('Token limit for one run')); expect(await page.getByRole('dialog').count()).toBe(0)
}, 30_000)

test('an agent that passes its limit gives one notice, which opens its run', async () => {
  await sees('first-agent'); await app.evaluate(({ app }) => { const all = (globalThis as unknown as { notices: unknown[] }).notices = [] as unknown[]; app.on('notice' as never, ((notice: unknown, open: () => void) => { all.push(notice); (globalThis as unknown as { open: () => void }).open = open }) as never) })
  const notices = () => app.evaluate(() => (globalThis as unknown as { notices: unknown[] }).notices)
  await page.evaluate(() => window.dashboard.changeSettings({ tokenLimit: 1_000 })); await new Promise((r) => setTimeout(r, 1_500)); expect(await notices()).toEqual([])
  fake.add(fake.log('a1'), says('m2', { tool: 'Bash', output: 2_000 })); await expect.poll(notices, { timeout: 6_000 }).toEqual([{ runId: 'a1', title: 'first-agent passed your 1k limit', body: 'It has used 2k tokens.' }])
  fake.add(fake.log('a1'), says('m3', { tool: 'Bash', output: 2_000 })); await sees('4k'); expect(await notices()).toHaveLength(1)
  await app.evaluate(() => { (globalThis as unknown as { open: () => void }).open() }); await comes(page.getByRole('dialog'))
}, 30_000)

test('feedback comes from the logs, opens its evidence, and a dismissal and a rating last', async () => {
  const failed = (id: string) => ({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } })
  for (const m of ['f1', 'f2', 'f3']) fake.add(fake.log('a1'), says(m, { tool: 'Bash', input: { command: 'npm test', description: 'Run the unit tests' } }), failed(`t-${m}`))
  fake.meta('done', { agentType: 'done-agent' }); fake.add(fake.log('done'), user('go'), says('d1', { tool: 'SubagentHandback', input: { message: 'Done' } }))
  await page.getByRole('button', { name: 'Feedback, 1 item' }).click({ timeout: 8_000 }); await sees('"Run the unit tests" failed 3 times.')
  await page.getByRole('button', { name: 'Evidence' }).click(); await expect.poll(() => page.locator('[data-found="true"]').count(), { timeout: 4_000 }).toBe(3); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Dismiss/ }).click(); await sees('Nothing to improve right now.', 4_000)
  await page.getByRole('button', { name: 'Agents' }).click(); await page.getByRole('button', { name: /^Finished/ }).click(); const good = () => page.getByRole('button', { name: 'Good work by done-agent' })
  await good().click(); await expect.poll(() => good().getAttribute('aria-pressed'), { timeout: 4_000 }).toBe('true')
  await app.close(); app = await _electron.launch(options()); page = await app.firstWindow(); await page.getByRole('button', { name: /^Finished/ }).click(); expect(await good().getAttribute('aria-pressed')).toBe('true'); expect(await page.getByRole('button', { name: 'Feedback', exact: true }).count()).toBe(1)
}, 40_000)
test('open details follow a rating that another version gives and takes back', async () => {
  fake.meta('done', { agentType: 'done-agent' }); fake.add(fake.log('done'), user('go'), says('d1', { tool: 'SubagentHandback', input: { message: 'All fixed' } })); const elsewhere = new RatingStore(fake.dataDir)
  await page.getByRole('button', { name: /^Finished/ }).click({ timeout: 8_000 }); await page.getByRole('button', { name: /^done-agent/ }).click(); const good = page.getByRole('dialog').getByRole('button', { name: /^Good work/ }); await good.waitFor()
  for (const [rating, pressed] of [['up', 'true'], [null, 'false']] as const) { await elsewhere.rate('done', 'done-agent', rating); await expect.poll(() => good.getAttribute('aria-pressed'), { timeout: 8_000 }).toBe(pressed) }
}, 40_000)
test('the note that an agent got, and what it wrote about its trouble, are in the details and among the suggestions', async () => {
  const failed = (id: string) => ({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } }), log = fake.log('done')
  fake.meta('done', { agentType: 'done-agent' }); fake.add(log, user('Fix the total')); for (const m of ['d1', 'd2', 'd3']) fake.add(log, says(m, { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }), failed(`t-${m}`))
  fake.add(log, ...noted('t-d3'), says('d4', { text: '[[lesson]] Say how to run the tests.' }), says('d5', { tool: 'SubagentHandback', input: { message: 'All fixed' } }))
  await page.getByRole('button', { name: /^Finished/ }).click({ timeout: 8_000 }); await page.getByRole('button', { name: /^done-agent/ }).click(); const dialog = page.getByRole('dialog')
  await comes(dialog.getByText('Subherd told it that "Run the tests" has failed 3 times.')); await comes(dialog.getByRole('heading', { name: 'What would have helped' })); await comes(dialog.getByText('Say how to run the tests.')); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Feedback, / }).click(); await sees('Written by the agent. It may repeat text that it read. Check it before you act on it.')
}, 40_000)
/** The app without Playwright, which can't follow it into another start. `alone.cjs` does what the files say. */
async function startAlone(work: (o: { root: string; start(): ChildProcess; first: ChildProcess; tell(what: 'quit' | 'open' | 'list'): Promise<void>; windows(): number[] }) => Promise<void>, prepare = (_data: string) => {}, more: Record<string, string> = {}) {
  const root = join(fake.root, 'alone'), data = join(root, 'data'); mkdirSync(data, { recursive: true }); prepare(data)
  const { args, env } = options(data, [join(import.meta.dirname, 'alone.cjs')]), start = () => spawn(createRequire(import.meta.url)('electron') as unknown as string, args, { env: { ...env, ALONE: root, ...more }, stdio: 'ignore' })
  const windows = () => { try { return readFileSync(join(root, 'windows'), 'utf8').trim().split('\n').map(Number) } catch { return [] } }
  const tell = async (what: string) => { writeFileSync(join(root, what), ''); await expect.poll(() => existsSync(join(root, what)), { timeout: 4_000, interval: 10 }).toBe(false) }
  const first = start(); try {
    await expect.poll(() => windows().length && existsSync(join(data, 'addon.lock')), { timeout: 15_000, interval: 10 }).toBe(true); await work({ root, start, first, tell, windows })
  } finally { for (const pid of new Set([first.pid!, ...windows()])) { try { process.kill(pid, 'SIGKILL') } catch { /* It ended by itself. */ } await expect.poll(() => isRunning(pid), { timeout: 5_000 }).toBe(false) } }
}
const isRunning = (pid: number) => { try { return process.kill(pid, 0) } catch { return false } }
const ends = async (child: ChildProcess) => { if (child.exitCode === null && child.signalCode === null) await once(child, 'exit', { signal: AbortSignal.timeout(10_000) }) }
const inData = (root: string) => (readdirSync(join(root, 'data'), { recursive: true }) as string[]).filter((name) => /^addon/.test(name)), MANIFEST = join('addon', '.claude-plugin', 'plugin.json')

test.each([1, 2, 5])('quitting in the middle of preparing the add-on, %i times, leaves neither half of it nor a lock behind', async (times) => {
  await startAlone(async ({ root, first, tell, windows }) => {
    for (let i = 0; i < times; i++) await tell('quit')
    await new Promise((r) => setTimeout(r, 200)); expect(first.exitCode).toBe(null); expect(first.signalCode).toBe(null); expect(inData(root)).not.toContain(MANIFEST)
    writeFileSync(join(root, 'go'), ''); await ends(first); expect(first.exitCode).toBe(0); expect(inData(root)).toContain(MANIFEST); expect(inData(root).filter((name) => /\.(tmp|lock|takeover)$/.test(name))).toEqual([])
    // Nobody asked for it again.
    await new Promise((r) => setTimeout(r, 1_000)); expect(windows()).toHaveLength(1)
  })
}, 40_000)
// The app and its engine are both stuck in a read, see never-answers.cjs. Windows has no such files.
test.skipIf(process.platform === 'win32')('quitting while the disk never answers ends the app and all its processes', async () => {
  await startAlone(async ({ root, first, tell }) => {
    // Its window is there before the processes that draw it and read the logs are.
    const all = () => JSON.parse(readFileSync(join(root, 'processes'), 'utf8')) as { pid: number; what: string }[], NEEDED = ['Browser', 'Tab', 'dashboard-engine']
    const has = () => NEEDED.filter((what) => all().some((p) => p.what === what))
    await expect.poll(async () => { await tell('list'); return has() }, { timeout: 15_000 }).toEqual(NEEDED)
    const stuck = () => new Set(readFileSync(join(root, 'stuck'), 'utf8').trim().split('\n').map(Number)); await expect.poll(() => all().filter(({ pid }) => stuck().has(pid)).map((p) => p.what).sort(), { timeout: 4_000 }).toEqual(['Browser', 'dashboard-engine'])
    const from = Date.now(); await tell('quit'); await ends(first); const took = Date.now() - from; expect(took).toBeGreaterThan(2_500); expect(took).toBeLessThan(6_000)
    // As it was when it was told to quit.
    expect(has()).toEqual(NEEDED); expect(all().length).toBeGreaterThan(2); await expect.poll(() => all().filter(({ pid }) => isRunning(pid)), { timeout: 3_000 }).toEqual([])
  }, (data) => { writeFileSync(join(data, 'addon.lock'), ''); mkdirSync(join(data, 'addon', '.claude-plugin'), { recursive: true }); for (const file of [MANIFEST, 'settings.json']) execFileSync('mkfifo', [join(data, file)]) }, { NODE_OPTIONS: `-r ${JSON.stringify(join(import.meta.dirname, 'never-answers.cjs'))}` })
}, 40_000)
test.each([['a second start', 'start', true], ['a click on its icon, on a Mac', 'open', true], ['a second start, when the time for the add-on runs out', 'start', false]] as const)('opened again while it quits, by %s, the app comes back once', async (_, how, inTime) => {
  await startAlone(async ({ root, start, first, tell, windows }) => {
    await tell('quit'); if (how === 'open') { await tell('open'); await tell('open') } else { const second = start(); await ends(second); expect(second.exitCode).toBe(0) }
    expect(isRunning(first.pid!)).toBe(true); if (inTime) writeFileSync(join(root, 'go'), ''); await ends(first); expect(inData(root).includes(MANIFEST)).toBe(inTime)
    await expect.poll(() => windows().length, { timeout: 10_000 }).toBe(2); await new Promise((r) => setTimeout(r, 1_500)); expect(windows()).toHaveLength(2); expect(isRunning(windows()[1]!)).toBe(true)
  })
}, 60_000)
test('an add-on that cannot be prepared is explained, the app works all the same, and coming back tries again', async () => {
  // A file where the add-on's folder should be.
  await app.close(); const place = join(fake.dataDir, 'addon'); rmSync(place, { recursive: true, force: true }); writeFileSync(place, ''); app = await _electron.launch(options()); page = await app.firstWindow()
  await sees('first-agent'); await sees('The add-on could not be prepared. Copying it failed. Come back to this window later to try again.'); expect(await page.locator('.command code').count()).toBe(0)
  rmSync(place); await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]!.emit('focus') }); await comes(page.locator('.command code'))
  expect(existsSync(join(place, '.claude-plugin', 'plugin.json'))).toBe(true); expect(await page.getByText('could not be prepared').count()).toBe(0)
}, 40_000)
// A link to itself exists, but nobody can read it. Windows lets only some users make links.
test.skipIf(process.platform === 'win32')('an add-on that is there and cannot be read is the reason on the screen, until it can be', async () => {
  await app.close(); const manifest = join(fake.dataDir, 'addon', '.claude-plugin', 'plugin.json'); rmSync(manifest, { force: true }); mkdirSync(join(manifest, '..'), { recursive: true }); symlinkSync(manifest, manifest); app = await _electron.launch(options()); page = await app.firstWindow()
  await sees('first-agent'); await sees("The add-on could not be prepared. The one that is there is in use, or can't be read. Come back to this window later to try again.")
  rmSync(manifest); await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]!.emit('focus') }); await comes(page.locator('.command code'))
}, 40_000)
test('the add-on can be installed, used and removed with what the app shows, also with odd signs in the name of the data folder', async () => {
  await app.close(); const data = join(fake.root, TROUBLE), claude = claudeWithPlugins(fake.root); mkdirSync(data); app = await _electron.launch(options(data)); page = await app.firstWindow()
  await sees('Show real percentages'); await expect.poll(() => existsSync(join(data, 'addon', '.claude-plugin', 'plugin.json')), { timeout: 8_000 }).toBe(true)
  expect((await typeAsShown((await page.locator('.command code').textContent())!, claude.bin)).code).toBe(0); expect(claude.state().sources).toEqual({ subherd: join(data, 'addon') }); expect((await type('claude start-agent', claude.bin)).out).toContain('[[plan]]')
  await page.getByRole('button', { name: 'Settings' }).click(); const settings = page.getByRole('region', { name: 'Remove the checklist add-on' })
  expect((await typeAsShown((await settings.locator('code').textContent())!, claude.bin)).code).toBe(0); expect(claude.state()).toEqual({ sources: {}, plugins: [] })
  await sees(`Subherd ${(JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8')) as { version: string }).version}`)
}, 60_000)
test('the add-on is among the built files, without what only the project needs', () => {
  expect(readdirSync(join(desktop, 'dist', 'addon')).sort()).toEqual(['.claude-plugin', 'app', 'hooks', 'open.mjs', 'skills']); for (const file of ['app/main.js', 'app/start.js', 'app/open.js', 'app/note.js', 'skills/open/SKILL.md', '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json', 'hooks/hooks.json', 'hooks/checklist.json']) expect(existsSync(join(desktop, 'dist', 'addon', file)), file).toBe(true)
})
test('the build is the one people get, not the slower one for developers', () => {
  const assets = join(desktop, 'dist', 'ui', 'assets')
  expect(readdirSync(assets).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(assets, f), 'utf8')).join('')).not.toContain('React DevTools')
})
/** How long a view or the details may take to open. GitHub's Windows is slower than what people have. */
const SOON = process.platform === 'win32' ? 2_000 : 1_000
test('hostile logs are only ever text, in every view, and ordinary runs stay right', async () => {
  const asked: string[] = [], errors: string[] = [], slow: string[] = [], own = (url: string) => url.startsWith('app://dashboard/')
  page.on('request', (r) => { if (!own(r.url())) asked.push(r.url()) }); page.on('dialog', (d) => { asked.push(d.message()); void d.dismiss() }); page.on('pageerror', (e) => errors.push(e.message))
  await sees('first-agent'); await page.evaluate(() => document.addEventListener('securitypolicyviolation', (e) => { document.title = `Refused ${e.blockedURI}` }))
  writeOrdinary(fake); writeHostile(fake); const before = performance.now(); await comes(page.locator('.card .name', { hasText: `busy-${SIZE.runs - 1}` })); await sees(ORDINARY.working)
  expect(performance.now() - before).toBeLessThan(8_000)
  /** What the page never makes itself, so it could only come from a log. */
  const strangers = () => page.evaluate(() => [...document.body.querySelectorAll('*')].filter((e) => e.matches('a, area, img, picture, video, audio, script:not([src^="/assets/"]), iframe, frame, object, embed, form, style, link, base, meta') || e.getAttributeNames().some((n) => /^on|href|^src(doc)?$/.test(n) && e.localName !== 'script')).map((e) => e.outerHTML.slice(0, 200)))
  const view = async (name: string, part: string) => {
    const from = performance.now(); await page.getByRole('navigation').getByRole('button', { name: new RegExp(`^${name}`) }).click(); await comes(page.locator(part)); const took = performance.now() - from
    if (took > SOON) slow.push(`${name}: ${took}`); expect(await strangers()).toEqual([])
  }
  /** Opens the details of each of these. */
  const openAll = async (which: string) => {
    for (const one of await page.locator(which).all()) {
      const from = performance.now(); await one.click(); await comes(page.getByRole('dialog').getByRole('heading')); if (performance.now() - from > SOON) slow.push(await one.innerText())
      await comes(page.getByRole('dialog').locator('h3')); expect(await strangers()).toEqual([]); await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' })
    }
  }
  for (const fold of await page.locator('.fold').all()) await fold.click()
  const shop = page.getByRole('region', { name: ORDINARY.project, exact: true }); await comes(shop.getByText(`${ORDINARY.progress}%`))
  for (const [agent, told] of [[ORDINARY.working, ORDINARY.step], [ORDINARY.finished, ORDINARY.report]] as const) { await shop.locator('.card', { hasText: agent }).click(); await comes(page.getByRole('dialog').getByText(told)); await page.keyboard.press('Escape') }
  await openAll('.card'); await view('Mascots', '.worker'); await view('Feedback', 'main li'); await sees(ORDINARY.failed); await openAll('main li .actions button:first-of-type')
  await view('History', '.run'); await comes(page.locator('.run', { hasText: ORDINARY.finished })); await openAll('.run'); await view('Settings', 'input'); await view('Agents', '.card')
  expect(await page.locator('body').innerText()).not.toMatch(/Infinity|NaN|undefined|\[object/)
  expect(asked).toEqual([]); expect(errors).toEqual([]); expect(slow).toEqual([]); expect(app.windows()).toHaveLength(1); expect(await page.title()).toBe('Subherd'); expect(await page.evaluate(() => 'EVIL' in window)).toBe(false); expect(own(page.url())).toBe(true)
}, 60_000 + SIZE.runs * 2_000)
test('stays readable at 200% zoom, and shows where the keyboard is', async () => {
  fake.meta('done', { agentType: 'my-feature-builder' }); fake.add(fake.log('done'), user('go'), says('d1', { tool: 'SubagentHandback', input: { message: 'ok' } })); await sees('first-agent')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.setZoomFactor(2)); await page.waitForFunction(() => innerWidth < 700)
  const { gauge, mascot } = await page.evaluate(() => { const box = (s: string) => document.querySelector(s)!.getBoundingClientRect(); return { gauge: box('.stage .gauge'), mascot: box('.stage .mascot') } })
  expect(gauge.width).toBeLessThan(230); expect(mascot.top).toBeLessThan(gauge.bottom)
  await page.getByRole('button', { name: 'History' }).click(); const name = page.locator('.run .name', { hasText: 'my-feature-builder' }); await name.waitFor({ timeout: 8_000 })
  expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await page.getByLabel('From').focus(); const rings: string[] = []
  for (let i = 0; i < 4; i++) { rings.push(await page.getByLabel('From').evaluate((e) => getComputedStyle(e).outlineStyle)); await page.keyboard.press('Tab') }
  expect(rings).toEqual(Array(4).fill('solid'))
}, 40_000)
