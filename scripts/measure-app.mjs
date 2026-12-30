// Measures the processor use of the whole desktop app, all its processes together, with its window showing
// 12 made-up agents that each write 5 lines a second for 30 seconds (or SECONDS). Uses a temporary folder only.
import { fork } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright'
import { runnerImport } from 'vite'

const SECONDS = Number(process.env.SECONDS ?? 30)
const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const { HOME_VARIABLE, BACKGROUND_VARIABLE } = (await runnerImport(here('../packages/engine/src/brand.ts'), { configFile: false, logLevel: 'error' })).module
const root = mkdtempSync(join(tmpdir(), 'app-speed-'))
const live = join(root, 'claude', 'projects', '-work-app', 'live', 'subagents')
mkdirSync(live, { recursive: true })
for (let a = 0; a < 12; a++) writeFileSync(join(live, `agent-live${a}.meta.json`), JSON.stringify({ agentType: `agent-${a}`, description: 'Made up' }))

const app = await _electron.launch({
  // A window behind another one would stop drawing, and the result would look too good.
  args: [process.env.APP_DIR ?? here('../packages/desktop'), '--disable-features=MacWebContentsOcclusion,CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', ...(process.env.FLAGS?.split(' ') ?? [])],
  env: { ...process.env, CLAUDE_CONFIG_DIR: join(root, 'claude'), [HOME_VARIABLE]: join(root, 'data'), [BACKGROUND_VARIABLE]: '1' },
})
try {
  const page = await app.firstWindow()
  const used = () => app.evaluate(({ app }) => Object.fromEntries(app.getAppMetrics().map((m) => [m.name ?? m.type, m.cpu.cumulativeCPUUsage ?? NaN])))
  const writer = fork(here('./measure-speed.mjs'), ['write', live], { env: { ...process.env, AGENTS: '12', EVERY: '200', SECONDS: String(SECONDS + 6) } })
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 12, null, { timeout: 5_000 })
  await new Promise((done) => setTimeout(done, 3_000)) // starting up is not what is measured
  await page.evaluate(() => {
    window.changes = 0
    new MutationObserver((list) => { window.changes += list.length }).observe(document.querySelector('main'), { subtree: true, childList: true, characterData: true, attributes: true })
  })
  // Other programs on the computer disturb this, so three stretches are measured and the middle one counts.
  const stretches = []
  for (let i = 0; i < 3; i++) {
    const before = await used(), from = performance.now()
    await new Promise((done) => setTimeout(done, (SECONDS * 1_000) / 3))
    const after = await used(), seconds = (performance.now() - from) / 1_000
    const parts = Object.entries(after).map(([name, s]) => [name, ((s - (before[name] ?? 0)) / seconds) * 100])
    stretches.push({ total: parts.reduce((n, [, p]) => n + p, 0), parts })
  }
  stretches.sort((a, b) => a.total - b.total)
  const { total, parts } = stretches[1]
  const { visible, changes } = await page.evaluate(() => ({ visible: document.visibilityState === 'visible', changes: window.changes }))

  const waits = []
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    writeFileSync(join(live, `agent-new${i}.meta.json`), JSON.stringify({ agentType: `new-${i}` }))
    writeFileSync(join(live, `agent-new${i}.jsonl`), `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: '/work/app', message: { role: 'user', content: 'go' } })}\n`)
    await page.waitForFunction((name) => [...document.querySelectorAll('.name')].some((n) => n.textContent === name), `new-${i}`, { timeout: 6_000, polling: 20 })
    waits.push(Math.round(performance.now() - start))
  }
  writer.kill()

  console.log(`${total.toFixed(1)}% of one core (${stretches[0].total.toFixed(1)} to ${stretches[2].total.toFixed(1)}): ${parts.map(([n, p]) => `${n} ${p.toFixed(1)}%`).join(', ')}`)
  console.log(`window ${visible ? 'visible' : 'HIDDEN, so this result does not count'}, ${changes} changes on screen in ${SECONDS} s`)
  console.log(`a new agent is on screen after ${waits.join(', ')} ms`)
  process.exitCode = total < 5 && visible && Math.max(...waits) < 1_000 ? 0 : 1
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
