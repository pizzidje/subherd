import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FAILING_NOTE, stopReason } from '../src/note-text.js'

/** A temporary, made-up Claude folder. */
export class FakeClaude {
  readonly root = mkdtempSync(join(tmpdir(), 'engine-'))
  readonly claudeDir = join(this.root, 'claude')
  readonly dataDir = join(this.root, 'data')
  readonly subagents: string
  constructor(readonly session = 's1', readonly cwd = '/work/my-app') {
    this.subagents = join(this.claudeDir, 'projects', '-work-my-app', session, 'subagents')
    mkdirSync(this.subagents, { recursive: true })
  }
  log(id: string) { return join(this.subagents, `agent-${id}.jsonl`) }
  metaFile(id: string) { return join(this.subagents, `agent-${id}.meta.json`) }
  get mainLog() { return join(this.claudeDir, 'projects', '-work-my-app', `${this.session}.jsonl`) }
  get compactions() { return join(this.subagents, 'model-calls', 'calls.jsonl.record') }
  /** Records a context compaction of the log holding the message with this uuid. */
  compact(first: string, requestId: string, output: number, at = Date.now()) {
    mkdirSync(join(this.subagents, 'model-calls'), { recursive: true })
    const base = { type: 'attachment', timestamp: stamp(at) }
    this.add(this.compactions,
      { ...base, uuid: `s-${requestId}`, attachment: { sent: { model: 'claude-opus-5-6', from: { runs: [{ first }] } } } },
      { ...base, uuid: `c-${requestId}`, parentUuid: `s-${requestId}`, attachment: { came: { requestId, usage: { output_tokens: output } } } })
  }
  meta(id: string, o: object = {}) {
    writeFileSync(this.metaFile(id), JSON.stringify({ agentType: 'qa', isBuiltIn: false, description: 'Test things', ...o }))
  }
  add(file: string, ...rows: object[]) {
    appendFileSync(file, rows.map((r) => `${JSON.stringify({ cwd: this.cwd, ...r })}\n`).join(''))
  }
  remove() { rmSync(this.root, { recursive: true, force: true }) }
}

const stamp = (at: number) => new Date(at).toISOString()
export const user = (text: string, at = Date.now()) => ({ type: 'user', timestamp: stamp(at), message: { content: text } })
export const says = (id: string, o: { text?: string; tool?: string; input?: object; output?: number; input_tokens?: number; cached?: number; at?: number } = {}) => ({
  type: 'assistant', timestamp: stamp(o.at ?? Date.now()),
  message: {
    id, model: 'claude-opus-5-6', stop_reason: 'tool_use', usage: { output_tokens: o.output ?? 10, ...(o.input_tokens ? { input_tokens: o.input_tokens } : {}), ...(o.cached ? { cache_read_input_tokens: o.cached } : {}) },
    content: [...(o.text ? [{ type: 'text', text: o.text }] : []), ...(o.tool ? [{ type: 'tool_use', id: `t-${id}`, name: o.tool, input: o.input ?? {} }] : [])],
  },
})

/** The record that Claude Code keeps of an installed plugin. */
export function installPlugin(claudeDir: string, { id = 'subherd@subherd', scope = 'user', folder = 'plugins' } = {}): void {
  mkdirSync(join(claudeDir, folder), { recursive: true })
  writeFileSync(join(claudeDir, folder, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { [id]: [{ scope, installPath: '/somewhere/addon', version: '0.1.0' }] } }))
}

/** What Claude Code writes into a subagent's log when a hook of the plugin adds the note after a failed call. */
export const noted = (callId: string, at = Date.now()) => {
  const base = { timestamp: stamp(at), type: 'attachment', agentId: 'a1', hookName: 'PostToolUseFailure:Bash' }
  return [
    { ...base, uuid: `s-${callId}`, attachment: { type: 'hook_success', hookEvent: 'PostToolUseFailure', toolUseID: callId, content: '' } },
    { ...base, uuid: `n-${callId}`, attachment: { type: 'hook_additional_context', hookEvent: 'PostToolUseFailure', toolUseID: callId, content: [FAILING_NOTE] } },
  ]
}

/** What Claude Code writes into a subagent's log when a hook ends its work. */
export const stoppedAtLimit = (callId: string, message = stopReason(120, 100), at = Date.now()) => ({
  timestamp: stamp(at), type: 'attachment', agentId: 'a1', uuid: `x-${callId}`,
  attachment: { type: 'hook_stopped_continuation', message, hookName: 'PostToolBatch', toolUseID: `hook-${callId}`, hookEvent: 'PostToolBatch' },
})
