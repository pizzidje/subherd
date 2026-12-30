// Measures the engine's processor use while 12 made-up agents (or AGENTS) each write a line every 200 ms (or EVERY) for
// 30 seconds (or SECONDS), in a session with 208 agents that finished 10 minutes ago, beside 300 older runs. Uses a
// temporary folder only. The other measuring scripts use its `write` part for their agents.
import { fork } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SECONDS = Number(process.env.SECONDS ?? 30)
const AGENTS = Number(process.env.AGENTS ?? 12), EVERY = Number(process.env.EVERY ?? 200)
/** How many lines each agent writes. */
const LINES = Math.ceil((SECONDS * 1_000) / EVERY)
const row = (id, i, tool, at = new Date()) => `${JSON.stringify({
  type: 'assistant', timestamp: at.toISOString(), cwd: '/work/app',
  message: { id, model: 'claude-opus-5-6', stop_reason: 'tool_use', usage: { output_tokens: 10, cache_read_input_tokens: 50_000 },
    content: [{ type: 'text', text: 'x'.repeat(2_000) }, { type: 'tool_use', id: `${id}-${i}`, name: tool, input: { file_path: `/work/app/${i}` } }] },
})}\n`

if (process.argv[2] === 'write') {
  const dir = process.argv[3]
  let i = 0
  // Whoever started this may be gone, and SECONDS may be endless.
  process.on('disconnect', () => process.exit())
  const timer = setInterval(() => {
    for (let a = 0; a < AGENTS; a++) appendFileSync(join(dir, `agent-live${a}.jsonl`), row(`m${a}-${i}`, i, 'Read'))
    if (++i >= LINES) { clearInterval(timer); process.exit(0) }
  }, EVERY)
} else {
  const { createEngine } = await import('../packages/engine/dist/index.js')
  const root = mkdtempSync(join(tmpdir(), 'speed-'))
  const folder = (session) => { const d = join(root, 'claude', 'projects', '-work-app', session, 'subagents'); mkdirSync(d, { recursive: true }); return d }
  const old = folder('old'), live = folder('live')
  const yesterday = new Date(Date.now() - 30 * 3_600_000)
  const recently = new Date(Date.now() - 10 * 60_000)
  const finished = (dir, id, at, rows) => {
    const base = join(dir, `agent-${id}`)
    writeFileSync(`${base}.jsonl`, Array.from({ length: rows }, (_, i) => row(`${id}-${i}`, i, 'Bash', at)).join(''))
    writeFileSync(`${base}.meta.json`, JSON.stringify({ agentType: 'qa', finished: true }))
    for (const end of ['.jsonl', '.meta.json']) utimesSync(base + end, at, at)
  }
  for (let i = 0; i < 300; i++) finished(old, `old${i}`, yesterday, 1)
  for (let i = 0; i < 208; i++) finished(live, `done${i}`, recently, 50)
  for (let a = 0; a < AGENTS; a++) writeFileSync(join(live, `agent-live${a}.meta.json`), JSON.stringify({ agentType: 'qa' }))

  const engine = createEngine({ claudeDir: join(root, 'claude'), dataDir: join(root, 'data') })
  await engine.start()
  let updates = 0
  engine.onChange(() => updates++)
  const cpu = process.cpuUsage(), from = performance.now()
  await new Promise((done) => fork(fileURLToPath(import.meta.url), ['write', live]).on('exit', done))
  const { user, system } = process.cpuUsage(cpu)
  const percent = (user + system) / 10 / (performance.now() - from)
  await new Promise((done) => setTimeout(done, 1_000)) // the last lines may take up to a second
  const runs = engine.getState().projects[0].sessions[0].runs
  const waits = []
  for (let i = 0; i < 20; i++) {
    const start = performance.now(), id = `new${i}`
    writeFileSync(join(live, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'qa' }))
    writeFileSync(join(live, `agent-${id}.jsonl`), row(id, i, 'Read'))
    while (!engine.getRounds(id).length && performance.now() - start < 6_000) await new Promise((done) => setTimeout(done, 5))
    waits.push(performance.now() - start)
  }
  waits.sort((a, b) => a - b)
  const usual = Math.round(waits[10]), slowest = Math.round(waits.at(-1))
  await engine.stop()
  rmSync(root, { recursive: true, force: true })
  const done = runs.filter((r) => r.status === 'finished').length
  const seen = runs.filter((r) => r.id.startsWith('live')).reduce((n, r) => n + r.round.toolCalls.length, 0), expected = AGENTS * LINES
  console.log(`${percent.toFixed(1)}% of one core, ${updates} updates, ${seen} of ${expected} lines seen, ${done} of 208 finished`)
  console.log(`a new agent appears after ${usual} ms, ${slowest} ms at most (20 tries)`)
  process.exitCode = percent < 5 && seen === expected && usual < 1_000 ? 0 : 1
}
