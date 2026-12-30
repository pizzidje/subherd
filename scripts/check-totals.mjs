// Counts tokens straight from the raw logs with its own simple code, and compares every run with the engine.
// Prints IDs and numbers only. History is written to a temporary folder.
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEngine } from '../packages/engine/dist/index.js'

const root = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects')
const settled = Date.now() - 60_000
const total = (u) => (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
const rows = (path) => readFileSync(path, 'utf8').split('\n').flatMap((text) => { try { return [JSON.parse(text)] } catch { return [] } })
const files = readdirSync(root, { recursive: true })
const raw = new Map()
const ownerOf = new Map() // message uuid -> agent ID
for (const rel of files) {
  const id = /subagents[\\/]agent-([^\\/]+)\.jsonl$/.exec(rel)?.[1]
  if (!id || statSync(join(root, rel)).mtimeMs > settled) continue
  const byMessage = {}
  for (const { type, message, uuid } of rows(join(root, rel))) {
    if (uuid) ownerOf.set(uuid, id)
    if (type === 'assistant' && message?.usage) byMessage[message.id] = message.usage
  }
  raw.set(id, Object.values(byMessage).reduce((n, u) => n + total(u), 0))
}
// Context compactions are kept in a separate file per session.
let compactions = 0
for (const rel of files.filter((f) => f.endsWith('calls.jsonl.record'))) {
  const calls = rows(join(root, rel))
  const byUuid = new Map(calls.map((c) => [c.uuid, c]))
  for (const { parentUuid, attachment } of calls) {
    if (!attachment?.came?.usage) continue
    let request = byUuid.get(parentUuid)
    while (request && !request.attachment?.sent) request = byUuid.get(request.parentUuid)
    const owner = ownerOf.get(request?.attachment.sent.from.runs[0].first)
    if (owner) { compactions++; raw.set(owner, raw.get(owner) + total(attachment.came.usage)) }
  }
}

const dataDir = mkdtempSync(join(tmpdir(), 'check-'))
const engine = createEngine({ dataDir })
await engine.start()
const runs = await engine.loadHistory()
await engine.stop()
rmSync(dataDir, { recursive: true, force: true })

const counted = new Map(runs.map((r) => [r.id, r]))
let differences = 0
for (const [id, expected] of raw) {
  const t = counted.get(id)?.tokens
  const got = t ? t.input + t.output + t.cacheRead + t.cacheWrite5m + t.cacheWrite1h : 0
  if (got !== expected) { differences++; console.log(id, 'raw', expected, 'engine', got) }
}
const tally = (f) => Object.entries(runs.reduce((n, r) => ({ ...n, [f(r)]: (n[f(r)] ?? 0) + 1 }), {})).map(([k, n]) => `${k} ${n}`).join(', ')
console.log(`${raw.size} runs and ${compactions} compactions compared, ${differences} differences`)
console.log(`status: ${tally((r) => r.status)}`)
console.log(`rounds: ${tally((r) => (r.rounds.length > 1 ? 'several' : 'one'))}`)
process.exitCode = differences ? 1 : 0
