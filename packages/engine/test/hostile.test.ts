// What somebody could put into a log, an agent file or one of the folders to stop the app. None of it may freeze it, hide the other runs or be written elsewhere.
import { execFileSync } from 'node:child_process'
import { closeSync, constants, existsSync, mkdirSync, openSync, readdirSync, readFileSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { addonScopes, isSwitchedOff } from '../src/addon-state.js'
import { readCustomAgents } from '../src/agents.js'
import { lessonIn } from '../src/checklist.js'
import { Dashboard } from '../src/dashboard.js'
import { discover, readMeta } from '../src/discover.js'
import { createEngine } from '../src/index.js'
import { readLessons } from '../src/lessons.js'
import { clean } from '../src/list.js'
import { answer } from '../src/note-hook.js'
import { NoteStore } from '../src/note-store.js'
import { FAILING_NOTE, REMINDER } from '../src/note-text.js'
import { RatingStore } from '../src/ratings.js'
import { SettingsStore } from '../src/settings.js'
import { SummaryStore, type SavedRun } from '../src/summaries.js'
import { FakeClaude, says, user } from './fake-claude.js'
import { canLink } from './helpers.js'
import { callText } from '../src/words.js'

let fake: FakeClaude
beforeEach(() => { fake = new FakeClaude() })
afterEach(() => fake.remove())
const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }

describe('250,000 characters take no time', () => {
  const N = 250_000
  const quick = async (work: () => unknown) => { const from = performance.now(); await work(); expect(performance.now() - from).toBeLessThan(500) }
  test.each([['spaces', `a${' '.repeat(N)}b`], ['spaces first', `${' '.repeat(N)}\u2028b`], ['returns', `a${'\r'.repeat(N)}b`]])('as the name in an agent file: %s', async (_, name) => {
    put(join(fake.root, 'work', '.claude', 'agents', 'evil.md'), `---\nname:${name}\n---`)
    await quick(async () => { const [agent, ...more] = await readCustomAgents(fake.claudeDir, [join(fake.root, 'work')]); expect(more).toEqual([]); expect(agent!.name.length).toBeLessThanOrEqual(201) })
  })
  test('as the name of a connected tool', () => quick(() => callText({ name: `mcp__${'__'.repeat(N / 2)}\nb` })))
  test('as the start of a code block', () => quick(() => lessonIn(`${'`'.repeat(N)}\rx\n[[lesson]] no`)))
  test.each([['a title', '\x1b]', ';?'], ['colours', '\x1b[', ';1'], ['brackets', '\x9b', '['], ['many beginnings', '', '\x1b];'], ['long beginnings', '', `\x1b]${';?'.repeat(9)}`], ['a word', '\x1b]a', ';?']])('as a command for a terminal that never ends: %s', (_, start, more) => quick(() => clean(`${start}${more.repeat(N / more.length)}!`)))
})

/** A pipe that nobody writes to, or something that never ends. */
const bad: [string, (path: string) => void][] = process.platform === 'win32' ? [] : [
  ['a pipe', (path) => execFileSync('mkfifo', [path])], ['a link to /dev/zero', (path) => symlinkSync('/dev/zero', path)],
  ['a file of 3 GB', (path) => { writeFileSync(path, ''); truncateSync(path, 3e9) }],
]
describe.each(bad)('%s', { timeout: 15_000 }, (_, make) => {
  let path: string
  /** Whoever reads the pipe after all hears that it ended. Otherwise this program would never end either. */
  afterEach(async () => { if (path && existsSync(path)) for (let i = 0; i < 3; i++) { closeSync(openSync(path, constants.O_RDWR | constants.O_NONBLOCK)); await wait(10) } })
  const at = (...parts: string[]) => { path = join(...parts); mkdirSync(dirname(path), { recursive: true }); make(path) }
  /** A log is read whole, which takes a busy computer a while with 3 GB. */
  const soon = <T>(work: Promise<T>) => Promise.race([work, wait(10_000).then(() => { throw new Error('It never ended') })])

  test.each([['a meta file', () => fake.metaFile('bad')], ['the calls of the model', () => fake.compactions], ['the lessons', () => join(fake.claudeDir, 'improvement', 'state.json')], ['a summary', () => join(fake.dataDir, 'summaries', 's1', 'x.json')], ['a rating', () => join(fake.dataDir, 'ratings', 'x.json')], ['the settings', () => join(fake.dataDir, 'settings.json')], ["Claude Code's list of plugins", () => join(fake.claudeDir, 'plugins', 'installed_plugins.json')]])('as %s hides no good run', async (_what, file) => {
    for (const id of ['good', 'bad']) fake.add(fake.log(id), user('go'), says(`m-${id}`)); fake.meta('good'); at(file())
    const app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); let ids: string[] = []; app.onBoard((b) => { ids = b.projects.flatMap((p) => [...p.running, ...p.finished]).map((c) => c.id) })
    try { await soon(app.start()); expect(ids.sort()).toEqual(['bad', 'good']); expect((await soon(app.getHistory())).map((r) => r.id).sort()).toEqual(['bad', 'good']); expect(await soon(app.getLessons())).toEqual([]) } finally { void app.stop() }
  })
  test('is read as if it was not there, or as nothing that can be read', async () => {
    at(fake.metaFile('bad')); expect(await soon(readMeta(path))).toMatchObject({ agentType: 'unknown agent' })
    at(fake.claudeDir, 'improvement', 'state.json'); expect(await soon(readLessons(fake.claudeDir))).toEqual({ scores: [], lessons: [] })
    at(fake.claudeDir, 'plugins', 'installed_plugins.json'); expect(await soon(addonScopes(join(fake.claudeDir, 'plugins')))).toBeUndefined()
    at(fake.claudeDir, 'settings.json'); expect(await soon(isSwitchedOff(fake.claudeDir))).toBe(false)
    at(fake.dataDir, 'settings.json'); expect(await soon(new SettingsStore(fake.dataDir).reload())).toBeNull()
    at(fake.dataDir, 'ratings', 'x.json'); expect((await soon(new RatingStore(fake.dataDir).load())).size).toBe(0)
    at(fake.dataDir, 'summaries', 's1', 'x.json'); expect((await soon(new SummaryStore(fake.dataDir).load())).size).toBe(0)
  })
})

describe('a name of a file', () => {
  test('never leads out of the folder of the summaries', async () => {
    const projects = join(fake.claudeDir, 'projects'), settings = join(fake.dataDir, 'settings.json'), mine = '{"agentNotes":false}'; put(settings, mine)
    put(join(projects, '-tmp-p', '...jsonl'), ''); fake.add(join(projects, '-tmp-p', '...jsonl'), user('go')); mkdirSync(join(projects, 'subagents')); fake.add(join(projects, 'subagents', 'agent-settings.jsonl'), user('go'), says('m1'))
    fake.meta('a1'); fake.add(fake.log('a1'), user('go'), says('m2'))
    const engine = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir })
    try { await engine.start(); expect((await engine.loadHistory()).map((r) => r.id)).toEqual(['a1']) } finally { await engine.stop() }
    expect(readFileSync(settings, 'utf8')).toBe(mine)
  })
  // A teammate may have an ID such as name@team.
  test('may hold an @, but not as its first sign: found, saved, remembered and answered', async () => {
    const run = 'my-agent@my-team', session = 's@1', project = join(fake.claudeDir, 'projects', '-tmp-p'), mainLog = join(project, `${session}.jsonl`), log = (id: string) => join(project, session, 'subagents', `agent-${id}.jsonl`)
    const failed = (id: string) => ({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: `t-${id}`, is_error: true, content: 'no' }] } }), input = { command: 'npm test' }
    put(mainLog, ''); fake.add(mainLog, user('go')); mkdirSync(dirname(log(run)), { recursive: true }); for (const id of [run, '@my-team']) fake.add(log(id), user('go'), ...['1', '2'].flatMap((n) => [says(`${id}-${n}`, { tool: 'Bash', input }), failed(`${id}-${n}`)]))
    const found = (await discover(fake.claudeDir)).find((s) => s.id === session); expect(found?.runs.map((r) => r.id)).toEqual([run])
    const app = createEngine({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); try { await app.start(); expect((await app.loadHistory()).map((r) => r.id)).toEqual([run]) } finally { await app.stop() }
    const summaries = new SummaryStore(fake.dataDir), [saved] = [...(await summaries.load()).values()], summary = saved?.summary ?? {} as SavedRun['summary']; await summaries.save({ ...saved!, summary: { ...summary, id: run, sessionId: session } }); expect(existsSync(join(fake.dataDir, 'summaries', session, `${run}.json`))).toBe(true)
    for (const wrong of ['@my-team', '../x@y', 'a/b@c']) await expect(summaries.save({ ...saved!, summary: { ...summary, id: wrong } }), wrong).rejects.toThrow('names of files')
    const asks = (id: string, event: string) => answer({ session_id: session, transcript_path: mainLog, agent_id: id, agent_type: 'my-agent', hook_event_name: event, tool_name: 'Bash', tool_input: input, tool_use_id: 't-now', is_interrupt: false }, { dataDir: fake.dataDir })
    expect(await asks(run, 'PostToolUseFailure')).toContain(FAILING_NOTE); expect(await asks('@my-team', 'PostToolUseFailure')).toBe('')
    // The note is remembered under that name, so another run is reminded, and the record goes when it is old.
    const notes = join(fake.dataDir, 'notes'); expect(readdirSync(notes).filter((name) => name.endsWith(`-${run}.json`))).toHaveLength(1); expect(await asks('other@my-team', 'SubagentStart')).toContain(REMINDER)
    await new NoteStore(fake.dataDir, () => Date.now() + 1e12).cleanUp(); expect(readdirSync(notes)).toEqual([])
    const ratings = new RatingStore(fake.dataDir); await ratings.rate(run, 'my-agent', 'up'); expect([...(await new RatingStore(fake.dataDir).load()).keys()]).toEqual([run])
  })
  test('long names in a meta file are cut', async () => {
    fake.meta('a1', { agentType: 'a'.repeat(5_000), description: 'd'.repeat(5_000), model: 'm'.repeat(5_000) }); const { agentType, description, model } = await readMeta(fake.metaFile('a1'))
    for (const text of [agentType, description, model!]) expect(text.length).toBeLessThanOrEqual(201)
  })
})
test.skipIf(!canLink)('a link to a folder with settings still counts', async () => { put(join(fake.root, 'mine.json'), '{"tokenLimit":5}'); mkdirSync(fake.dataDir); symlinkSync(join(fake.root, 'mine.json'), join(fake.dataDir, 'settings.json'), 'file'); expect((await new SettingsStore(fake.dataDir).load()).tokenLimit).toBe(5) })
