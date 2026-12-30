// Measures the processor use of the terminal app, in a real terminal of 160 x 50 (or SIZE) in which all cards fit, while
// 12 made-up agents (or AGENTS) each write a line every 200 ms (or EVERY), for 30 seconds (or SECONDS). Uses a temporary
// folder only. Normal use is about AGENTS=3 EVERY=2000.
// On Mac and Linux, because it needs their `script` command to make the terminal.
import { fork, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import xterm from '@xterm/headless'
import { runnerImport } from 'vite'
import { thenCleanUp } from './clean-up.mjs'

const SECONDS = Number(process.env.SECONDS ?? 30)
const AGENTS = Number(process.env.AGENTS ?? 12)
const [cols, rows] = (process.env.SIZE ?? '160x50').split('x').map(Number)
const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const { HOME_VARIABLE } = (await runnerImport(here('../packages/engine/src/brand.ts'), { configFile: false, logLevel: 'error' })).module
const root = mkdtempSync(join(tmpdir(), 'terminal-speed-'))
const live = join(root, 'claude', 'projects', '-work-app', 'live', 'subagents'), report = join(root, 'used.json'), helper = join(root, 'helper.mjs')
mkdirSync(live, { recursive: true })
for (let a = 0; a < AGENTS; a++) writeFileSync(join(live, `agent-live${a}.meta.json`), JSON.stringify({ agentType: `agent-${a}`, description: 'Made up' }))
// Runs inside the app: only a program itself knows its processor time exactly on every system.
writeFileSync(helper, `import { renameSync, writeFileSync } from 'node:fs'
process.on('SIGUSR2', () => { const { user, system } = process.cpuUsage(); writeFileSync(process.env.REPORT + '.new', JSON.stringify({ pid: process.pid, ms: (user + system) / 1_000 })); renameSync(process.env.REPORT + '.new', process.env.REPORT) })
writeFileSync(process.env.REPORT, JSON.stringify({ pid: process.pid }))
`)

// `cat` makes a plain pipe: on a Mac, `script` refuses the kind of input Node gives to a program.
const inside = `stty cols ${cols} rows ${rows}; exec "$NODE" --import "$HELPER" "$APP"`
const terminal = spawn('/bin/sh', ['-c', process.platform === 'darwin' ? `cat | script -q /dev/null /bin/sh -c '${inside}'` : `cat | script -qfec '${inside}' /dev/null`], {
  env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', NODE: process.execPath, HELPER: pathToFileURL(helper).href, REPORT: report, APP: here('../packages/terminal/dist/main.js'), CLAUDE_CONFIG_DIR: join(root, 'claude'), [HOME_VARIABLE]: join(root, 'data') },
  stdio: ['pipe', 'pipe', 'inherit'],
})
const ended = new Promise((done) => terminal.on('close', done))
const screen = new xterm.Terminal({ cols, rows, allowProposedApi: true, scrollback: 0 })
let drawings = 0
terminal.stdout.on('data', (bytes) => { drawings++; screen.write(bytes) })
const text = () => Array.from({ length: rows }, (_, y) => screen.buffer.active.getLine(y).translateToString(true)).join('\n')
async function until(check, what) {
  for (const end = performance.now() + 10_000; !check();) {
    if (performance.now() > end) throw new Error(`Waited 10 seconds for ${what}. The screen:\n${text()}`)
    await wait(5)
  }
}
const read = () => { try { return JSON.parse(readFileSync(report, 'utf8')) } catch { return {} } }
/** The app's processor time so far, in milliseconds. */
async function used(pid) {
  rmSync(report, { force: true })
  process.kill(pid, 'SIGUSR2')
  await until(() => read().ms !== undefined, 'the processor time')
  return read().ms
}

let writer, pid
/** Whether it is still there to be ended: the system may give the ID of one that has ended to another program. */
const isApp = () => { try { process.kill(pid, 0); return true } catch { return false } }
function removeNow() {
  writer?.kill('SIGKILL')
  pid ??= read().pid
  if (pid && isApp()) process.kill(pid, 'SIGKILL')
  terminal.kill()
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}
async function end() {
  writer?.kill()
  // After Ctrl+C the terminal around the app may be gone already.
  terminal.stdin.on('error', () => {}).end('q')
  await Promise.race([ended, wait(3_000)])
}
await thenCleanUp(async () => {
  await until(() => read().pid, 'the app to start')
  pid = read().pid
  // Goes on until it is ended, however slow the start is.
  writer = fork(here('./measure-speed.mjs'), ['write', live], { env: { ...process.env, SECONDS: 'Infinity' } })
  await until(() => new RegExp(`Running ${AGENTS}\\b`).test(text()), 'all agents')
  await wait(3_000) // starting up is not what is measured
  drawings = 0
  const before = await used(pid), from = performance.now()
  await wait(SECONDS * 1_000)
  const percent = ((await used(pid) - before) / (performance.now() - from)) * 100, drawn = drawings, asCards = text().includes('╭'), wrote = writer.exitCode === null && writer.signalCode === null

  const waits = []
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    writeFileSync(join(live, `agent-new${i}.meta.json`), JSON.stringify({ agentType: `new-${i}` }))
    writeFileSync(join(live, `agent-new${i}.jsonl`), `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: '/work/app', message: { role: 'user', content: 'go' } })}\n`)
    await until(() => text().includes(`new-${i}`), 'a new agent')
    waits.push(Math.round(performance.now() - start))
  }
  console.log(`${percent.toFixed(1)}% of one core at ${cols} x ${rows}, with ${asCards ? 'cards' : 'rows'}, ${drawn} pieces of output in ${SECONDS} s`)
  console.log(`a new agent is on screen after ${waits.join(', ')} ms`)
  if (!wrote) console.log('The agents stopped writing meanwhile, so this result does not count.')
  process.exitCode = percent < 5 && wrote && drawn > 0 && Math.max(...waits) < 1_000 ? 0 : 1
}, { end, removeNow })
