// Runs the checklist trial. Usage: CLAUDE_BIN=/path/to/claude node run.mjs <output folder>
// The folder must be new or empty. Uses your own Claude account: one short session per prompt, each capped at $1.
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { roundsOf, scoreRun } from './score.mjs'

const bin = process.env.CLAUDE_BIN ?? 'claude'
const out = resolve(process.argv[2] ?? join(import.meta.dirname, 'output', new Date().toISOString().replace(/[:.]/g, '-')))
const addon = resolve(import.meta.dirname, '..')
const claudeDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')
// An API key or address set in the shell would be used instead of the account you're signed in to.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name === 'CLAUDE_CONFIG_DIR' || !/^(ANTHROPIC|CLAUDE)/.test(name)))
const prompts = JSON.parse(readFileSync(join(import.meta.dirname, 'prompts.json'), 'utf8'))

const FILES = {
  'package.json': '{ "type": "module" }\n',
  'notes.md': '# Notes\n\nA tiny shop helper. cart.js adds up a basket and dates.js counts delivery days.\n',
  'cart.js': 'export function total(items) {\n  let sum = 0\n  for (let i = 1; i < items.length; i++) sum += items[i].price * items[i].quantity\n  return sum\n}\n\n// Should print 25\nconsole.log(total([{ price: 5, quantity: 1 }, { price: 10, quantity: 2 }]))\n',
  'dates.js': "export function daysBetween(a, b) {\n  return new Date(b).getDate() - new Date(a).getDate()\n}\n\n// Should print 3\nconsole.log(daysBetween('2026-01-30', '2026-02-02'))\n",
}

// Records every SubagentStart, to see whether it also runs for follow-up messages.
const startsFile = (cwd) => join(cwd, '..', `${basename(cwd)}-starts.txt`)
const countStarts = (cwd) => (existsSync(startsFile(cwd)) ? readFileSync(startsFile(cwd), 'utf8').match(/"hook_event_name"/g)?.length ?? 0 : 0)
const recordStarts = (cwd) => JSON.stringify({ hooks: { SubagentStart: [{ hooks: [{ type: 'command', command: `cat >> "${startsFile(cwd)}"` }] }] } })

function claude(cwd, session, prompt) {
  const args = ['-p', prompt, '--plugin-dir', addon, '--model', 'sonnet', '--max-budget-usd', '1', '--output-format', 'json', '--settings', recordStarts(cwd), '--session-id', session,
    '--permission-mode', 'acceptEdits', '--allowedTools', 'Agent,SendMessage,Read,Grep,Glob,Write,Edit,Bash(node *)']
  return new Promise((done) => {
    let text = ''
    const child = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(() => child.kill(), 8 * 60_000)
    child.stdout.on('data', (d) => (text += d))
    child.stderr.on('data', (d) => (text += d))
    child.on('error', (e) => { clearTimeout(timer); done({ code: 1, text: e.message }) })
    child.on('close', (code) => { clearTimeout(timer); done({ code, text }) })
  })
}

function subagentLogs(session) {
  const projects = join(claudeDir, 'projects')
  for (const p of readdirSync(projects)) {
    const dir = join(projects, p, session, 'subagents')
    if (existsSync(dir)) return readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => join(dir, f))
  }
  return []
}

async function trial({ kind, ask, then }, i) {
  const cwd = join(out, `trial-${i + 1}`)
  mkdirSync(cwd, { recursive: true })
  for (const [name, body] of Object.entries(FILES)) writeFileSync(join(cwd, name), body)
  const session = randomUUID()
  const followUp = then ? ` When it has reported back, send that same subagent a follow-up message asking it to ${then}. Do not start a second subagent.` : ''
  const run = await claude(cwd, session, `Use the Agent tool to start exactly one general-purpose subagent and give it this whole task: ${ask}.${followUp} Work only in the current folder. Do none of the work yourself.`)
  const scored = subagentLogs(session).map((f) => roundsOf(readFileSync(f, 'utf8')).map((r) => ({ ...scoreRun(r.texts), tools: r.tools })))
  const all = scored.flat()
  const usable = all.length >= (then ? 2 : 1) && all.every((s) => s.usable)
  return { trial: i + 1, kind, exit: run.code, agents: scored.length, starts: countStarts(cwd), usable, rounds: all, ...(run.code ? { message: run.text.slice(0, 300) } : {}) }
}

// Files from an earlier trial would make the tasks easier and add to the counts.
if (existsSync(out) && readdirSync(out).length) {
  console.log(`${out} is not empty. Give a new folder.`)
  process.exit(1)
}
const account = spawnSync(bin, ['auth', 'status'], { env, encoding: 'utf8' })
if (account.error) {
  console.log("Can't find Claude Code. Install it, or set CLAUDE_BIN to its location.")
  process.exit(1)
}
if (!/"loggedIn": true/.test(account.stdout ?? '')) {
  console.log('Claude Code is not signed in, so nothing was started. Run "claude auth login" first.')
  process.exit(1)
}

const results = new Array(prompts.length)
let next = 0
await Promise.all(Array.from({ length: 5 }, async () => {
  while (next < prompts.length) {
    const i = next++
    results[i] = await trial(prompts[i], i)
    console.log(JSON.stringify(results[i]))
  }
}))
console.log(`usable: ${results.filter((r) => r.usable).length} of ${results.length}`)
