// Measures what the extension costs in VS Code: the processor time of all of VS Code's processes with the dashboard's tab
// showing, minus the same window without the extension's engine: once before it was started and once after the tab was closed
// and its minute was over. All while 12 made-up agents (or AGENTS) each write a line every 200 ms (or EVERY), for 30 seconds
// each time (or SECONDS). Normal use is about AGENTS=3 EVERY=2000. Takes about 6 minutes. Opens the installed VS Code, with
// folders of its own. On a Mac, where `ps` counts exactly enough.
import { execFileSync, fork } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'
import { thenCleanUp, within } from './clean-up.mjs'

if (process.platform !== 'darwin') { console.log('This works on a Mac only.'); process.exit(1) }
const SECONDS = Number(process.env.SECONDS ?? 30)
const AGENTS = Number(process.env.AGENTS ?? 12)
/** In percent of one core: how much short looks may differ (or a quarter of what they show), and the two stretches without the extension. */
const STEADY = 1.5, MOST_APART = 1
const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const [{ TestCode }, { APP_NAME, HOME_VARIABLE }] = await Promise.all(['../packages/vscode/test/open-vscode.ts', '../packages/engine/src/brand.ts'].map(async (file) => (await runnerImport(here(file), { configFile: false, logLevel: 'error' })).module))
const root = mkdtempSync(join(tmpdir(), 'code-speed-'))
const live = join(root, 'claude', 'projects', '-work-app', 'live', 'subagents')
mkdirSync(live, { recursive: true })
for (let a = 0; a < AGENTS; a++) writeFileSync(join(live, `agent-live${a}.meta.json`), JSON.stringify({ agentType: `agent-${a}`, description: 'Made up' }))

const code = new TestCode({ CLAUDE_CONFIG_DIR: join(root, 'claude'), [HOME_VARIABLE]: join(root, 'data') })
let writer, starting
/** Why the result can't be trusted. */
const doubts = []
const doubt = (text) => { doubts.push(text); console.log(`Careful: ${text}`) }
/** Seconds of processor time so far, by process. */
function used() {
  const text = execFileSync('ps', ['-o', 'pid=,time=', '-p', code.processes().join()], { encoding: 'utf8' })
  return new Map([...text.matchAll(/^\s*(\d+)\s+(?:(\d+):)?(\d+):([\d.]+)$/gm)].map(([, pid, h = 0, m, s]) => [pid, h * 3_600 + m * 60 + Number(s)]))
}
/** Percent of one core, of all processes together, and which of them ended meanwhile: what those used is not in it. One that starts meanwhile counts from its start. */
async function measure(seconds) {
  const before = used(), from = performance.now()
  await wait(seconds * 1_000)
  const after = used(), took = (performance.now() - from) / 1_000
  return { percent: ([...after].reduce((sum, [pid, s]) => sum + s - (before.get(pid) ?? 0), 0) / took) * 100, ended: [...before.keys()].filter((pid) => !after.has(pid)) }
}
const tab = () => code.page.frameLocator('iframe.webview').frameLocator('#active-frame')
/** Hidden windows draw nothing, which costs less. */
async function checkVisible(when, withTab) {
  if (await within(10, 'the window', code.page.evaluate(() => document.visibilityState)) !== 'visible') doubt(`the window was hidden ${when}`)
  if (withTab && !await within(10, 'the tab', tab().locator('body').evaluate((_, agents) => document.visibilityState === 'visible' && document.querySelectorAll('.card').length === agents, AGENTS))) doubt(`the tab was hidden or incomplete ${when}`)
}
/** One stretch that counts. */
async function stretch(name, { withTab = false } = {}) {
  await checkVisible(`before the stretch ${name}`, withTab)
  const { percent, ended } = await measure(SECONDS)
  await checkVisible(`after the stretch ${name}`, withTab)
  if (ended.length) doubt(`${ended.length} of VS Code's processes ended during the stretch ${name} (${ended.join(', ')}), so their use is missing`)
  if (writer.exitCode !== null || writer.signalCode !== null) doubt(`the agents stopped writing during the stretch ${name}`)
  console.log(`${name}: ${percent.toFixed(1)}% of one core`)
  return percent
}
/** VS Code goes on with starting up for a while. Waits until three short looks in a row are about the same. */
async function untilSteady(name) {
  const looks = []
  for (const end = performance.now() + 120_000; ;) {
    looks.push((await measure(5)).percent)
    const last = looks.slice(-3)
    const apart = Math.max(...last) - Math.min(...last), usual = last.reduce((a, b) => a + b) / last.length
    if (last.length === 3 && apart < Math.max(STEADY, usual / 4)) return
    if (performance.now() > end) { doubt(`VS Code was not steady after 2 minutes, ${name}: ${last.map((n) => n.toFixed(1)).join(', ')}%`); return }
  }
}

const removeNow = () => { writer?.kill('SIGKILL'); try { code.removeNow() } finally { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } }
// One that is still starting can't be ended yet.
const end = async () => { writer?.kill(); await starting?.catch(() => {}); await code.remove() }
await thenCleanUp(async () => {
  starting = code.start()
  await starting
  // Goes on until it is ended.
  writer = fork(here('./measure-speed.mjs'), ['write', live], { env: { ...process.env, SECONDS: 'Infinity' } })
  // About half a minute after its start, VS Code is busy once more for some seconds.
  await wait(60_000)
  await untilSteady('before the extension started')
  if (code.engines().length) throw new Error('The extension already runs')
  const before = await stretch('before the extension started')

  await code.run(`${APP_NAME}: Open Dashboard`)
  await tab().locator('.card').nth(AGENTS - 1).waitFor({ timeout: 30_000 })
  await untilSteady('with the tab')
  const withTab = await stretch('with the tab', { withTab: true })

  const waits = []
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    writeFileSync(join(live, `agent-new${i}.meta.json`), JSON.stringify({ agentType: `new-${i}` }))
    writeFileSync(join(live, `agent-new${i}.jsonl`), `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: '/work/app', message: { role: 'user', content: 'go' } })}\n`)
    await within(10, 'a new agent', tab().locator('body').evaluate((_, name) => new Promise((done) => { const timer = setInterval(() => { if ([...document.querySelectorAll('.name')].some((n) => n.textContent === name)) { clearInterval(timer); done() } }, 20) }), `new-${i}`))
    waits.push(Math.round(performance.now() - start))
  }

  await code.run('View: Close Editor')
  for (const late = performance.now() + 90_000; code.engines().length;) {
    if (performance.now() > late) throw new Error('The engine still runs a minute and a half after the tab was closed')
    await wait(1_000)
  }
  await untilSteady('after the tab was closed')
  const after = await stretch('after the tab was closed')

  const costs = withTab - (before + after) / 2
  if (Math.abs(before - after) > MOST_APART) doubt('VS Code by itself used a different amount before and after, so nobody can tell what the extension used')
  console.log(`the extension costs ${costs.toFixed(1)}% of one core: VS Code uses ${withTab.toFixed(1)}% with the tab, and without it ${before.toFixed(1)}% before and ${after.toFixed(1)}% after`)
  console.log(`a new agent is on screen after ${waits.join(', ')} ms`)
  if (doubts.length) console.log('This result does not count, for the reasons above.')
  process.exitCode = costs < 5 && !doubts.length && Math.max(...waits) < 1_000 ? 0 : 1
}, { end, removeNow })
