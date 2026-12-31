import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator } from 'playwright'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { RatingStore } from '../../engine/src/ratings.js'
import { FakeClaude, says, user } from '../../engine/test/fake-claude.js'
import { ORDINARY, SIZE, writeHostile, writeOrdinary } from '../../engine/test/hostile-logs.js'
import { isRunning, namesFile, TestCode } from './open-vscode.js'

const GRACE = 1_500
let fake: FakeClaude, code: TestCode

const agent = (id: string, agentType: string) => { fake.meta(id, { agentType }); fake.add(fake.log(id), user('go'), says(`m-${id}`, { tool: 'Bash', input: { command: 'npm test' } })) }
/** Started a while ago, as a real one: on Linux and Windows the time of a file can be a little earlier than the clock, and a mark from before the start doesn't count. */
const over = (id: string, agentType: string) => { fake.add(fake.log(id), user('Fix the total', Date.now() - 1_000), says(`m-${id}`, { text: 'All fixed' })); fake.meta(id, { agentType, finished: true }) }
const makeCode = (settings?: object, grace = GRACE) => new TestCode({ CLAUDE_CONFIG_DIR: fake.claudeDir, SUBHERD_HOME: fake.dataDir, SUBHERD_GRACE_MS: String(grace) }, settings, undefined, true)
beforeEach(() => { fake = new FakeClaude(); agent('a1', 'first-agent'); code = makeCode() })
afterEach(async () => { const left = await code.remove(); fake.remove(); expect(left).toEqual([]) })

/** VS Code puts a page into a frame of its own frame. Both are new each time the tab is shown. */
const outer = () => code.page.frameLocator('iframe.webview')
const inPage = (selector: string, options?: Parameters<Locator['locator']>[1]) => outer().frameLocator('#active-frame').locator(selector, options)
const text = (words: string | RegExp) => outer().frameLocator('#active-frame').getByText(words).first()
const button = (name: string) => outer().frameLocator('#active-frame').getByRole('button', { name, exact: true })
const sees = (words: string | RegExp, timeout = 10_000) => text(words).waitFor({ timeout })
/**
 * A page gets clicks only once it is drawn, which comes up to a tenth of a second after it is there. Until then they go to VS Code's own window and get lost.
 * Nobody can click so early, because there is nothing to see yet. A page that a test has called "old page" is not the one it waits for.
 */
const drawn = () => expect.poll(() => inPage('body').evaluate(() => [document.title, performance.getEntriesByName('first-contentful-paint').length]), { timeout: process.platform === 'win32' ? 30_000 : 10_000 }).toEqual(['Subherd', 1])
const open = async () => { await code.run('Subherd: Open Dashboard'); await drawn() }
const names = () => inPage('.card .name').allTextContents()
const tabs = () => code.page.locator('.tabs-container').getByRole('tab', { name: /^Subherd/ })
const readsFile = async () => { await code.page.getByRole('treeitem', { name: 'notes.txt' }).dblclick(); await code.page.getByRole('tab', { name: /^notes\.txt/ }).waitFor(); await gone(code.page.locator('iframe.webview:visible')) }
// What has no limit of its own here has one second.
/** An engine that ended is started again after half a second, and then has to read the logs. */
const gone = (what: Locator) => expect.poll(() => what.count(), { timeout: 10_000 }).toBe(0)
/** It has the grace of 1.5 seconds first, and a page or a window that closes comes before that. */
const ended = (pid: number, timeout = 10_000) => expect.poll(() => isRunning(pid), { timeout, interval: 100 }).toBe(false)
/** One look lists all processes of the computer, which takes half a second on Windows, and far more when GitHub's stands still. */
async function engine(): Promise<number> { await expect.poll(() => code.engines().length, { timeout: 10_000 }).toBe(1); return code.engines()[0]! }

test('what runs here is the packed .vsix, installed into a folder of its own, and not the folder of the project', async () => {
  const project = realpathSync.native(join(import.meta.dirname, '..'))
  expect(realpathSync.native(code.extension)).not.toContain(project); expect(code.extension).toMatch(/subherd\.subherd-\d/)
  await code.start(); await open(); await sees('first-agent'); const pid = await engine()
  // The engine's own command line names the file it runs.
  expect(namesFile(code.command(pid), join(code.extension, 'dist', 'engine-process.mjs')), code.command(pid)).toBe(true)
})

test('lists only the made-up agents, and new ones as they start', async () => {
  await code.start(); await open(); await sees('first-agent'); expect(await names()).toEqual(['first-agent'])
  agent('a2', 'second-agent'); await sees('second-agent', 4_000); expect((await names()).sort()).toEqual(['first-agent', 'second-agent'])
})

test('nothing starts with VS Code, and there is one tab, which the command brings to the front', async () => {
  await code.start(); await code.page.getByRole('treeitem', { name: 'notes.txt' }).waitFor(); await new Promise((r) => setTimeout(r, 3_000)); expect(code.engines()).toEqual([])
  await open(); await sees('first-agent'); const first = await engine()
  await open(); await sees('first-agent'); expect(await tabs().count()).toBe(1)
  await readsFile(); await open(); await sees('first-agent'); expect(await tabs().count()).toBe(1); expect(await engine()).toBe(first)
})

test('without a Claude folder it is empty, and agents appear once there is one', async () => {
  rmSync(fake.claudeDir, { recursive: true }); await code.start(); await open(); await sees('No subagents running.'); expect(await inPage('.card').count()).toBe(0)
  mkdirSync(fake.subagents, { recursive: true }); agent('a2', 'second-agent'); await sees('second-agent')
})

test('the page is cut off from the internet, and only known calls are answered', async () => {
  await code.start(); await open(); await sees('first-agent')
  const page = await inPage('body').evaluate(async () => {
    const refusedBy = new Promise<string>((resolve) => { document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective)) })
    const fetched = await fetch('https://example.com').then(() => 'reached', () => 'refused')
    const inline = document.createElement('script'); inline.textContent = 'window.wasRun = true'; document.head.append(inline)
    return { fetched, refusedBy: await refusedBy, inline: 'wasRun' in window, globals: [typeof (globalThis as Record<string, unknown>).require, typeof (globalThis as Record<string, unknown>).process] }
  })
  expect(page).toEqual({ fetched: 'refused', refusedBy: 'connect-src', inline: false, globals: ['undefined', 'undefined'] })
  const rules = await inPage('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  expect(rules!.replace(/nonce-[A-Za-z0-9+/=]{20,}/, 'nonce-X').replace(/style-src [^;]+/, 'style-src X')).toBe("default-src 'none'; script-src 'nonce-X'; style-src X; img-src data:; base-uri 'none'; form-action 'none'")

  await inPage('body').evaluate(() => { const got: unknown[] = []; Object.assign(window, { got }); addEventListener('message', ({ data }) => { if (data.type === 'reply') got.push(data) }) })
  // The page itself can't send these, so they take the way that its messages take through VS Code.
  const send = (message: unknown) => outer().locator('body').evaluate((_e, message) => { (window as unknown as Record<string, (channel: string, data: unknown) => void>).__vscode_post_message__!('onmessage', { message }) }, message)
  await send('nonsense'); await send({ type: 'call', method: 'getHistory', args: [] })
  await send({ type: 'call', id: 1, method: 'deleteAll', args: [] }); await send({ type: 'call', id: 2, method: 'rate', args: ['a1', 'best'] }); await send({ type: 'call', id: 3, method: 'getDetails', args: ['nobody', []] }); await send({ type: 'call', id: 4, method: 'rate', args: ['nobody', 'up'] })
  const got = () => inPage('body').evaluate(() => (window as unknown as { got: { id: number }[] }).got.sort((a, b) => a.id - b.id))
  await expect.poll(got).toEqual([{ type: 'reply', id: 1, failed: true }, { type: 'reply', id: 2, failed: true }, { type: 'reply', id: 3, value: null }, { type: 'reply', id: 4, failed: true }])
})

test('a name with commands for the page stays text', async () => {
  const name = '<img src=x onerror=document.title=1>'; agent('a2', name)
  await code.start(); await open(); await sees(name); expect(await inPage('img').count()).toBe(0); expect(await inPage('body').evaluate(() => document.title)).toBe('Subherd')
  await inPage('.card').filter({ hasText: name }).click(); await inPage('dialog').getByText(name).first().waitFor(); expect(await inPage('img').count()).toBe(0)
})

/** What neither the page nor the list makes itself, so it could only come from a log. */
const FOREIGN = 'a[href], area, img, picture, video, audio, script:not([nonce]), iframe, object, embed, form, base, [onerror], [onload], [onclick]'
test('hostile logs are only ever text, in every view and in the list, and ordinary runs stay right', async () => {
  writeOrdinary(fake); writeHostile(fake); await code.start(); await open(); const asked: string[] = []; code.page.on('request', (r) => { if (/evil/i.test(r.url())) asked.push(r.url()) })
  await inPage('.card .name', { hasText: `busy-${SIZE.runs - 1}` }).first().waitFor({ timeout: 20_000 }); const shop = inPage(`section[aria-label="${ORDINARY.project}"]`), slow: string[] = []
  await shop.getByText(`${ORDINARY.progress}%`).waitFor(); for (const agent of [ORDINARY.working, ORDINARY.failing]) await shop.getByText(agent, { exact: true }).waitFor()
  const strangers = () => inPage(`body :is(${FOREIGN})`).evaluateAll((all) => all.map((e) => e.outerHTML.slice(0, 200)))
  /** Opens a view and what is hostile in it, as far as a person would go. */
  const look = async (view: string, part: string, opens = part) => {
    const from = performance.now(); await inPage(`.views button[aria-label^="${view}"]`).click(); await inPage(part).first().waitFor(); if (performance.now() - from > 1_000) slow.push(view)
    expect(await strangers()).toEqual([]); const nasty = inPage(opens).filter({ hasText: 'EVIL' })
    for (let i = 0; i < Math.min(await nasty.count(), 14); i++) { await nasty.nth(i).click(); await inPage('dialog h3').first().waitFor(); expect(await strangers()).toEqual([]); await code.page.keyboard.press('Escape'); await gone(inPage('dialog')) }
  }
  await look('Agents', '.card'); await look('Mascots', '.worker'); await look('Feedback', 'main li', 'none'); await sees(ORDINARY.failed); await look('History', '.run'); await look('Settings', 'input', 'none')
  expect(await inPage('body').evaluate(() => ['EVIL' in window, document.title])).toEqual([false, 'Subherd'])

  // The list only draws the rows in sight, so it goes past all of them.
  await showList(); await row(/ working, /).first().waitFor(); await side('.monaco-list').hover(); const listed = new Set<string>(), found = new RegExp(`^${ORDINARY.working}, working, ${ORDINARY.progress}`)
  await vi.waitFor(async () => {
    expect(await code.page.locator(FOREIGN.split(', ').map((s) => `.sidebar .pane-body ${s}`).join()).count()).toBe(0)
    for (const it of await side('[role=treeitem]').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label') ?? ''))) listed.add(it)
    await code.page.mouse.wheel(0, 200); expect([...listed].filter((it) => found.test(it))).toHaveLength(1)
  }, { timeout: 20_000, interval: 50 })
  expect([...listed].filter((it) => /EVIL/.test(it)).length).toBeGreaterThan(5)
  expect([asked, slow]).toEqual([[], []]); expect(await tabs().count()).toBe(1)
})

test('details open and close with the keyboard alone', async () => {
  await code.start(); await open(); await sees('first-agent')
  await inPage('.card').first().focus(); await code.page.keyboard.press('Enter'); await inPage('dialog').getByText('npm').first().waitFor()
  // One more Tab would leave the page: the keyboard must not be trapped in a tab.
  await code.page.keyboard.press('Tab'); expect(await inPage('body').evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Close')
  await code.page.keyboard.press('Escape'); await gone(inPage('dialog')); expect(await inPage('body').evaluate(() => document.activeElement?.className)).toBe('card')
})

test('another tab and back keeps the view and the open run', async () => {
  await code.start(); await open(); await sees('first-agent'); await button('Mascots').click(); await inPage('.worker').click(); await inPage('dialog').getByText('npm').first().waitFor()
  // A mark that a page kept alive would still have.
  await inPage('body').evaluate(() => { document.title = 'old page' })
  await readsFile(); await tabs().click(); await inPage('dialog').getByText('npm').first().waitFor()
  expect(await inPage('body').evaluate(() => document.title)).toBe('Subherd'); expect(await inPage('.views [aria-current]').getAttribute('aria-label')).toBe('Mascots')
})

/** What the documents promise for a change in another version, and the time between two looks. */
const WITHIN_TWO_SECONDS = { timeout: 2_100, interval: 100 }
test('open details follow a rating that another version gives and takes back', async () => {
  over('done', 'done-agent'); await code.start(); await open(); await inPage('.fold').click(); await inPage('.card').filter({ hasText: 'done-agent' }).click(); const good = inPage('dialog .thumb[data-rating=up]'), elsewhere = new RatingStore(fake.dataDir); await good.waitFor()
  for (const [rating, pressed] of [['up', 'true'], [null, 'false']] as const) { await elsewhere.rate('done', 'done-agent', rating); await expect.poll(() => good.getAttribute('aria-pressed'), WITHIN_TWO_SECONDS).toBe(pressed) }
})

test('a crash of the engine is shown and repaired', async () => {
  await code.start(); await open(); await sees('first-agent'); process.kill(await engine(), 'SIGKILL'); await sees('Reconnecting'); await gone(inPage('text=Reconnecting'))
  agent('a2', 'second-agent'); await sees('second-agent')
})

test('the engine stops when the tab is out of sight for a while, and when it is closed', async () => {
  await code.start(); await open(); await sees('first-agent'); const first = await engine()
  await readsFile(); await ended(first); agent('a2', 'second-agent')
  await tabs().click(); await sees('second-agent'); expect(await inPage('text=Reconnecting').count()).toBe(0); const second = await engine(); expect(second).not.toBe(first)
  await tabs().click({ button: 'middle' }); await gone(tabs()); await ended(second); expect(code.engines()).toEqual([])
  await open(); await sees('second-agent')
})

test('the tab comes back with its view when the window is reloaded and when VS Code restarts, without leaving an engine', async () => {
  await code.remove(); code = makeCode({}, 60_000)
  await code.start(); await open(); await sees('first-agent'); await button('Mascots').click(); const first = await engine()
  const from = Date.now(); await code.reload(); await ended(first, Math.max(0, from + 10_000 - Date.now())); await inPage('.worker').waitFor({ timeout: 30_000 }); const second = await engine(); expect(second).not.toBe(first)
  await code.quit(); await ended(second); await code.start(); await inPage('.worker').waitFor({ timeout: 30_000 }); expect(await tabs().count()).toBe(1)
})

test('a tab that VS Code brought back unseen does not become a second one', async () => {
  await code.start(); await open(); await sees('first-agent'); await readsFile(); await code.reload()
  // VS Code brings the tabs back while it still starts its extensions.
  await expect.poll(() => tabs().count(), { timeout: 30_000 }).toBe(1); await code.page.getByRole('tab', { name: /^notes\.txt/ }).waitFor({ timeout: 30_000 })
  await open(); await sees('first-agent'); expect(await tabs().count()).toBe(1)
})

test('when VS Code restarts its extensions, the tab says that it lost touch, and the command brings it back', async () => {
  const alarm = 'The command "Subherd: Open Dashboard" brings it back.', stale = () => inPage('main').getAttribute('data-stale')
  const settings = readFileSync(code.settings, 'utf8')
  await code.start(); await open(); await sees('first-agent'); const first = await engine()
  await new Promise((r) => setTimeout(r, 13_000)); expect(await inPage('[role=alert]').count()).toBe(0); expect(await stale()).toBe('false')
  await code.run('Developer: Restart Extension Host'); await ended(first); agent('a2', 'second-agent'); await sees(alarm, 20_000); expect(await stale()).toBe('true')
  const numbers = () => inPage('.card').first().textContent(), then = await numbers(); await new Promise((r) => setTimeout(r, 2_500)); expect(await numbers()).toBe(then)
  // Its page is new after this, and never gets an answer.
  await readsFile(); await tabs().click(); await sees('Reading your logs'); await sees(alarm, 20_000); expect(await text('Reading your logs').count()).toBe(0); expect(code.engines()).toEqual([])
  await open(); await sees('second-agent'); expect(await tabs().count()).toBe(1); expect(await inPage('[role=alert]').count()).toBe(0); await engine()
  // While VS Code writes them, it can't quit without asking. By now it would have.
  expect(readFileSync(code.settings, 'utf8')).toBe(settings)
})

test('open details that close and come back with the connection leave the keyboard in the file the user writes in', async () => {
  await code.start(); await readsFile(); await open(); await sees('first-agent')
  // The page is a new one in the other group.
  await inPage('body').evaluate(() => { document.title = 'old page' }); await code.run('View: Move Editor into Next Group'); await drawn()
  const details = async () => { await inPage('.card').click(); await inPage('dialog').getByText('npm').first().waitFor() }, alarm = inPage('[role=alert]'); let typed = ''
  const type = async (letter: string, times = 1) => { for (let i = 0; i < times; i++) { await code.page.keyboard.press(letter); typed += letter; await new Promise((r) => setTimeout(r, 50)) } }
  const typeUntil = async (letter: string, alarms: number) => { for (const end = Date.now() + 30_000; await alarm.count() !== alarms && Date.now() < end;) await type(letter); expect(await alarm.count()).toBe(alarms) }
  const inFile = () => code.page.locator('.editor-group-container .monaco-editor').first().click()
  await details(); await inFile(); await code.page.keyboard.press('ControlOrMeta+a')
  // The page hears nothing for a while, as when the extensions stand still: VS Code hands it every message with this function.
  const hears = await inPage('body').evaluateHandle(() => { const own = window.postMessage; window.postMessage = () => {}; return () => { window.postMessage = own } })
  await typeUntil('a', 1); await type('b', 20); await hears.evaluate((again) => again()); await typeUntil('c', 0); await type('d', 20); expect(await inPage('dialog').count()).toBe(0)
  await details(); await inFile(); await code.run('Developer: Restart Extension Host'); await typeUntil('e', 1); expect(await inPage('dialog').count()).toBe(0); await type('f', 20)
  await code.page.keyboard.press('ControlOrMeta+s'); await expect.poll(() => readFileSync(join(code.project, 'notes.txt'), 'utf8')).toBe(typed)
})

test('when the tests lose touch with VS Code, it quits all the same, and the failure says so', async () => {
  // Playwright then says that it has closed VS Code, and does nothing.
  await code.start(); Object.assign(code, { app: { close: async () => {} } }); expect(await code.remove()).toEqual(['Playwright lost its connection to VS Code, which was still running.'])
})

test('no engine stays behind when VS Code is killed', async () => {
  await code.remove(); code = makeCode({}, 60_000)
  await code.start(); await open(); await sees('first-agent'); const pid = await engine(); code.kill(); await ended(pid)
})

test('looks the same in a light theme, without the styles of VS Code', async () => {
  await code.remove(); code = makeCode({ 'workbench.colorTheme': 'Default Light Modern' })
  await code.start(); await open(); await sees('first-agent'); await sees('Show real percentages')
  const styles = await inPage('body').evaluate((body) => {
    const plain = body.appendChild(document.createElement('code')), of = (e: Element) => getComputedStyle(e), { padding, backgroundColor, color, fontSize } = of(body), code = of(plain)
    return { light: body.classList.contains('vscode-light'), padding, backgroundColor, color, fontSize, scrollbar: of(document.documentElement).scrollbarColor, code: [code.color, code.backgroundColor, code.padding], font: of(body).fontFamily === of(document.documentElement).fontFamily }
  })
  expect(styles).toEqual({ light: true, padding: '0px', backgroundColor: 'rgb(0, 0, 0)', color: 'rgb(255, 255, 255)', fontSize: '13px', scrollbar: 'auto', code: ['rgb(255, 255, 255)', 'rgba(0, 0, 0, 0)', '0px'], font: true })
})

test('the offer has the command for the copy in the data folder, that copy is there, and the settings say how to remove it and which version this is', async () => {
  await code.start(); await open(); await sees('Show real percentages')
  expect(await inPage('.command code').first().textContent()).toContain(join(fake.dataDir, 'addon')); await expect.poll(() => { try { return JSON.parse(readFileSync(join(fake.dataDir, 'addon', '.claude-plugin', 'plugin.json'), 'utf8')).name } catch { return undefined } }).toBe('subherd')
  await button('Settings').click(); await sees(/claude plugin uninstall .+(\n|; )claude plugin marketplace remove /); await sees(process.platform === 'win32' ? /To remove it, run this in PowerShell/ : /To remove it, run this in a terminal/); await sees(`Subherd ${(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version}`)
})

/** The list in the side bar. */
const icon = () => code.page.locator('.activitybar a.action-label[aria-label^="Subagents"]')
const badge = async () => (await code.page.locator('.activitybar .badge[aria-label^="Subagents"] .badge-content:visible').allTextContents()).join('')
/** The page has it a few milliseconds after the extension gives it. */
const badgeIs = (count: string, timeout = 1_000) => expect.poll(badge, { timeout }).toBe(count)
/** Right after the list or the tab opens, VS Code loads the extension and starts the engine first: 45 to 1005 milliseconds in twelve starts on GitHub's Windows. After a restart of the extensions it starts their program first: 401 to 597 milliseconds. */
const STARTING = 3_000
const side = (selector = '') => code.page.locator(`.sidebar .pane-body ${selector}`)
const row = (name: string | RegExp) => side().getByRole('treeitem', { name })
const listSays = (words: string, timeout = 10_000) => side().getByText(words, { exact: true }).waitFor({ timeout })
// The badge lies over the icon, and both are in this.
const clickIcon = () => icon().locator('..').click()
const showList = async () => { await clickIcon(); await code.page.locator('.sidebar').getByRole('heading', { name: 'Subagents' }).first().waitFor() }
const hideList = async () => { await clickIcon(); await code.page.locator('.sidebar').waitFor({ state: 'hidden' }) }
const killEngine = async () => { const pid = await engine(); process.kill(pid, 'SIGKILL'); await ended(pid) }

test('the list shows the agents, and a click opens the details in the tab', async () => {
  await code.start(); await showList(); await row(/^first-agent, working, no percentage/).waitFor(); expect(await row(/^first-agent/).textContent()).toBe('first-agentRunning npm · 1 tool call'); await badgeIs('1'); expect(await tabs().count()).toBe(0)
  agent('a2', 'second-agent'); await row(/^second-agent/).waitFor({ timeout: 4_000 }); await badgeIs('2')
  await row(/^second-agent/).click(); await inPage('dialog').getByText('second-agent').first().waitFor(); await row(/^first-agent/).click(); await inPage('dialog').getByText('first-agent').first().waitFor(); expect(await tabs().count()).toBe(1)
})

test('after details that the list opened, the keyboard goes on at the card, and can leave the tab and come back', async () => {
  agent('a2', 'second-agent'); await code.start(); await showList(); await row(/^second-agent/).click(); await inPage('dialog').getByText('npm').first().waitFor()
  const at = () => inPage('body').evaluate(() => (document.activeElement as HTMLElement).dataset.run)
  await code.page.keyboard.press('Escape'); await gone(inPage('dialog')); expect(await at()).toBe('a2'); await code.page.keyboard.press('ArrowLeft'); expect(await at()).toBe('a1')
  // F6 does nothing in a tab that an extension draws, so the documents name these.
  const inFront = (selector: string) => expect.poll(() => code.page.evaluate((s) => document.activeElement?.matches(s), selector)).toBe(true)
  await code.page.keyboard.press('ControlOrMeta+0'); await inFront('.sidebar .monaco-list'); await code.page.keyboard.press('ControlOrMeta+1'); await inFront('iframe.webview')
})

test('the keyboard opens a run too, and the button above the list opens the dashboard', async () => {
  await code.start(); await showList(); await row(/^first-agent/).waitFor(); await code.page.locator('.sidebar').getByRole('button', { name: 'Open Dashboard' }).click(); await sees('first-agent'); expect(await inPage('dialog').count()).toBe(0)
  await code.run('Subagents: Focus on Subagents View'); await expect.poll(() => code.page.evaluate(() => document.activeElement?.matches('.sidebar .monaco-list'))).toBe(true)
  // Right after the list of commands closes, VS Code may still lose a key.
  await expect.poll(async () => { await code.page.keyboard.press('ArrowDown'); return side('.monaco-list-row.focused').count() }).toBe(1); await code.page.keyboard.press('Enter'); await inPage('dialog').getByText('npm').first().waitFor()
})

test('text from a log stays text in the list: no icons, no links, no styles', async () => {
  const name = '$(alert) **x** [y](command:workbench.action.quit)', title = '$(bug) <b>z</b>'; fake.meta('a2', { agentType: name, description: title }); fake.add(fake.log('a2'), user('go'))
  await code.start(); await showList(); const it = row(/^\$\(alert\)/); await it.waitFor(); expect(await it.textContent()).toBe(`${name}${title} · No tool calls yet`)
  expect(await it.locator('.codicon-alert, .codicon-bug, b, strong, a[href]').count()).toBe(0); const hover = code.page.locator('.monaco-hover').filter({ hasText: 'No tool calls yet' })
  // When the list is drawn again just then, VS Code shows no tooltip until the mouse moves. So it moves again, as a person's does.
  await vi.waitFor(async () => { await code.page.mouse.move(0, 0); await it.hover(); await hover.waitFor({ timeout: 3_000 }) }, { timeout: 30_000 })
  expect(await hover.textContent()).toContain(`${name}\nWorking\n${title}\nNo tool calls yet`); expect(await hover.locator('.codicon-alert, .codicon-bug, b, strong, a').count()).toBe(0)
})

test('an open group and the selection stay when the rows change', async () => {
  over('d1', 'done-agent'); await code.start(); await showList(); const group = row(/^Finished/); await group.waitFor(); expect(await group.getAttribute('aria-expanded')).toBe('false'); await group.click(); await row(/^done-agent, finished/).click()
  await inPage('dialog').getByText('done-agent').first().waitFor(); over('d2', 'other-agent'); await row('Finished (2)').waitFor(); await row(/^other-agent/).waitFor(); expect(await group.getAttribute('aria-expanded')).toBe('true'); expect(await row(/^done-agent/).getAttribute('aria-selected')).toBe('true')
})

test('when VS Code restarts its extensions, an open list comes back by itself, without the old badge', async () => {
  await code.start(); await showList(); await badgeIs('1', STARTING); const first = await engine()
  await code.run('Developer: Restart Extension Host'); await ended(first); over('a1', 'first-agent'); await row('Finished (1)').waitFor({ timeout: 20_000 }); expect(await engine()).not.toBe(first); expect(await badge()).toBe('')
})

// VS Code itself brings back a side bar of an extension only when the window is reloaded. After it was closed, an installed one shows the Explorer again. It was different while the tests loaded the extension from its folder.
test('the list comes back and reads when the window is reloaded, and after VS Code was closed nothing starts until the list or the tab is looked at, also not for a tab behind another', async () => {
  await code.remove(); code = makeCode({}, 60_000)
  await code.start(); await showList(); await row(/^first-agent/).waitFor(); const first = await engine(); await code.reload(); await row(/^first-agent/).waitFor({ timeout: 30_000 }); await ended(first); const second = await engine(); await code.quit(); await ended(second); agent('a2', 'second-agent')
  await code.start(); await code.page.getByRole('treeitem', { name: 'notes.txt' }).waitFor({ timeout: 30_000 }); await new Promise((r) => setTimeout(r, 5_000)); expect(code.engines()).toEqual([])
  await showList(); await row(/^second-agent/).waitFor({ timeout: 30_000 }); const third = await engine(); await open(); await sees('second-agent'); await code.run('View: Show Explorer'); await readsFile(); await code.quit(); await ended(third)
  await code.start(); await tabs().waitFor({ timeout: 30_000 }); await new Promise((r) => setTimeout(r, 5_000)); expect(code.engines()).toEqual([]); await tabs().click(); await sees('second-agent'); const fourth = await engine(); await code.quit(); await ended(fourth)
  // A tab that was in front starts with VS Code, without anybody looking for it.
  await code.start(); await sees('second-agent', 30_000); await engine()
})

test('a list that was moved to the panel comes back with VS Code and starts reading there', async () => {
  await code.remove(); code = makeCode({}, 60_000)
  const inPanel = () => code.page.locator('.part.panel .pane-body').getByRole('treeitem', { name: /^first-agent/ })
  await code.start(); await showList(); await row(/^first-agent/).waitFor()
  const quick = code.page.locator('.quick-input-widget'), choose = (name: string) => quick.locator('.quick-input-list .monaco-list-row').filter({ hasText: name }).first().click()
  // Not "Move Focused View": VS Code sometimes forgets which view has the focus, also while the list has it, and then doesn't offer that command.
  await code.page.keyboard.press('F1'); await quick.locator('input[type="text"]').first().fill('>View: Move View'); await choose('View: Move View'); await choose('Subagents'); await choose('New Panel Entry')
  await inPanel().waitFor(); const first = await engine(); await code.quit(); await ended(first)
  await code.start(); await inPanel().waitFor({ timeout: 30_000 }); await engine()
})

test('when VS Code restarts its extensions while the list is hidden, its badge goes', async () => {
  await code.start(); await open(); await sees('first-agent'); await badgeIs('1', STARTING); const first = await engine()
  await code.run('Developer: Restart Extension Host'); await ended(first); await badgeIs('', STARTING)
})

test('an empty list says what to do, and has agents once there are some', async () => {
  rmSync(fake.claudeDir, { recursive: true }); await code.start(); await showList(); await listSays('No subagents running. Start one in Claude Code and it appears here.'); expect(await badge()).toBe('')
  mkdirSync(fake.subagents, { recursive: true }); agent('a2', 'second-agent'); await row(/^second-agent/).waitFor(); await gone(side('.welcome-view-content:visible'))
})

test('the list and the tab say so when only hidden built-in agents run', async () => {
  const words = 'Only hidden built-in agents are running.'; fake.meta('a1', { agentType: 'first-agent', isBuiltIn: true }); mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(join(fake.dataDir, 'settings.json'), JSON.stringify({ hideBuiltIn: true }))
  await code.start(); await showList(); await listSays(words); expect(await badge()).toBe(''); await open(); await sees(words); agent('a2', 'second-agent'); await row(/^second-agent/).waitFor(); await gone(side('.welcome-view-content:visible'))
})

test('after a crash the list says that its numbers are old, and after three it can be started again', async () => {
  await code.start(); await showList(); await row(/^first-agent/).waitFor()
  // The next engine may be there before this could look, so the page notes what the list says from before the crash.
  await code.page.evaluate(() => { const said: string[] = [], list = document.querySelector('.sidebar')!; Object.assign(window, { said }); new MutationObserver(() => { said.push(list.querySelector('.pane-body .message')?.textContent ?? '') }).observe(list, { childList: true, subtree: true, characterData: true }) })
  const said = () => code.page.evaluate(() => (window as unknown as { said: string[] }).said.splice(0).join('\n'))
  // The list changes once a second at most.
  for (let i = 0; i < 2; i++) { await said(); await killEngine(); let all = ''; await expect.poll(async () => { all += await said(); return all }, { timeout: 3_000 }).toContain('Reconnecting. These numbers may be out of date.'); await gone(side('.message:visible').filter({ hasText: 'Reconnecting' })) }
  await killEngine(); await listSays('The dashboard stopped reading your logs.'); expect(await row(/^first-agent/).count()).toBe(0); expect(await badge()).toBe(''); expect(code.engines()).toEqual([])
  await side().getByRole('button', { name: 'Try again' }).click(); await row(/^first-agent/).waitFor(); await engine(); await badgeIs('1')
})

test('the engine runs while the list or the tab can be seen, and nothing is left when both are hidden', async () => {
  await code.start(); await showList(); await row(/^first-agent/).waitFor(); const first = await engine(); await open(); await sees('first-agent'); expect(await engine()).toBe(first)
  await hideList(); await new Promise((r) => setTimeout(r, 3 * GRACE)); expect(await engine()).toBe(first); expect(await badge()).toBe('1')
  await tabs().click({ button: 'middle' }); await ended(first); expect(code.engines()).toEqual([]); await badgeIs('')
  agent('a2', 'second-agent'); await showList(); await row(/^second-agent/).waitFor(); await engine()
  await hideList(); await expect.poll(() => code.engines(), { timeout: 10_000 }).toEqual([]); await badgeIs('')
})

test('the help for agents can be switched off and on again, and the focus stays on its switch', async () => {
  await code.start(); await open(); await sees('first-agent'); await button('Settings').click(); const help = outer().frameLocator('#active-frame').getByRole('checkbox', { name: 'Help agents while they work' }); expect(await help.isChecked()).toBe(true)
  // The engine saves it in its turn, after what it is reading, and on Windows only when nothing else has the file open.
  for (const on of [false, true]) {
    await help.click(); await expect.poll(() => { try { return JSON.parse(readFileSync(join(fake.dataDir, 'settings.json'), 'utf8')).agentNotes } catch { return undefined } }, { timeout: 3_000 }).toBe(on)
    await expect.poll(() => help.isChecked()).toBe(on); expect(await help.evaluate((box) => box.ownerDocument.activeElement === box)).toBe(true)
  }
})

test('Copy hands the command to the clipboard, which the page may write to', async () => {
  await code.start(); await open(); await sees('Show real percentages'); const command = await inPage('.command code').first().textContent()
  // What the user has on the clipboard stays there: this looks at what would be written, and whether that is allowed.
  await inPage('body').evaluate(() => { const copied: string[] = []; Object.assign(window, { copied }); navigator.clipboard.writeText = async (text) => { copied.push(text) } })
  await button('Copy').click(); await button('Copied').waitFor(); expect(await inPage('body').evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual([command])
  expect(await inPage('body').evaluate(() => navigator.permissions.query({ name: 'clipboard-write' as PermissionName }).then((p) => p.state))).toBe('granted')
})
