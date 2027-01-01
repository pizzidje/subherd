import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import type { Board } from '../src/board.js'
import { Dashboard } from '../src/dashboard.js'
import { writePrivately } from '../src/files.js'
import { RatingStore } from '../src/ratings.js'
import type { Settings } from '../src/settings-shape.js'
import { SettingsStore } from '../src/settings.js'
import { FakeClaude, noted, says, stoppedAtLimit, user } from './fake-claude.js'
import { refusalsLeft, refuse, refuseNothing } from './refuse.js'

vi.mock('node:fs/promises', async (original) => (await import('./refuse.js')).refusing(await original()))

let fake: FakeClaude, app: Dashboard, board: Board, settings: Settings
const others: Dashboard[] = []
const make = () => { app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); app.onBoard((b) => { board = b }); app.onSettings((s) => { settings = s }); return app.start() }
beforeEach(() => { fake = new FakeClaude(); fake.meta('a1', { agentType: 'qa' }); fake.add(fake.log('a1'), user('go')) })
afterEach(async () => { vi.restoreAllMocks(); refuseNothing(); await Promise.all([app, ...others.splice(0)].map((d) => d.stop())); fake.remove() })
const soon = (check: () => void) => vi.waitFor(check, { timeout: 4_000, interval: 20 })
const failed = (id: string) => ({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } })
const failThreeTimes = (id = 'a1') => { for (const m of ['m1', 'm2', 'm3']) fake.add(fake.log(id), says(m, { tool: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }), failed(`t-${m}`)) }
const troubled = (id: string, withNote: boolean) => {
  failThreeTimes(id); if (withNote) fake.add(fake.log(id), ...noted('t-m3'))
  fake.add(fake.log(id), says('m4', { text: '[[lesson]] Say how to run the tests.' }))
}
const cards = () => board.projects.flatMap((p) => [...p.running, ...p.finished])

test('a rating shows on the card, counts as a score, lasts and can be taken back', async () => {
  mkdirSync(join(fake.claudeDir, 'agents'), { recursive: true }); writeFileSync(join(fake.claudeDir, 'agents', 'qa.md'), '---\nname: qa\n---')
  for (const id of ['a2', 'a3']) { fake.meta(id); fake.add(fake.log(id), user('go')) }
  await make(); expect(cards().map((c) => c.rating)).toEqual([null, null, null])
  for (const id of ['a1', 'a2', 'a3']) await app.rate(id, 'down'); expect(cards().map((c) => c.rating)).toEqual(['down', 'down', 'down']); expect((await app.getDetails('a1', []))!.rating).toBe('down'); expect(board.feedback.map((i) => i.label)).toEqual(['Keep or discard'])
  await app.rate('a1', null); expect(cards().find((c) => c.id === 'a1')!.rating).toBeNull(); expect(board.feedback).toEqual([])
  await app.stop(); await make(); expect(cards().filter((c) => c.rating === 'down')).toHaveLength(2)
})
test('an unknown run cannot be rated', async () => { await make(); await expect(app.rate('../x', 'up')).rejects.toThrow() })
test('feedback can be dismissed and brought back', async () => {
  failThreeTimes(); await make(); await soon(() => expect(board.feedback).toHaveLength(1)); const { id, what } = board.feedback[0]!; expect(what).toBe('"Run the tests" failed 3 times.')
  await app.dismiss(id, true); expect(board.feedback).toEqual([]); expect(settings.dismissed).toEqual([id]); await app.dismiss(id, false); expect(board.feedback[0]!.id).toBe(id)
})
test('a new limit applies at once', async () => {
  fake.add(fake.log('a1'), says('m1', { output: 50 })); await make(); expect(cards()[0]!.overLimit).toBeNull()
  await app.changeSettings({ tokenLimit: 40 }); expect(cards()[0]!.overLimit).toBe(40); expect(board.feedback[0]!.what).toBe('Used 50 tokens, over your 40 limit.')
})
test('passes on lessons, details and history', async () => {
  mkdirSync(join(fake.claudeDir, 'improvement')); writeFileSync(join(fake.claudeDir, 'improvement', 'state.json'), JSON.stringify({ qa: { scores: {}, keys: { a: { kind: 'strength', lesson: 'Good', status: 'active' } } } }))
  await make(); expect(await app.getLessons()).toEqual([{ agentType: 'qa', lessons: [{ kind: 'strength', text: 'Good' }] }]); expect((await app.getDetails('a1', []))!.id).toBe('a1'); expect((await app.getHistory()).map((r) => r.id)).toEqual(['a1'])
})
const over = (id: string, type = 'qa') => { fake.meta(id, { agentType: type }); fake.add(fake.log(id), user('Fix the total'), says(`h-${id}`, { tool: 'SubagentHandback', input: { message: 'All fixed' } })) }
test('nothing about a hidden built-in agent is shown or counted, and it all comes back', async () => {
  const lesson = { scores: {}, keys: { a: { kind: 'strength', lesson: 'Good', status: 'active' } } }; mkdirSync(join(fake.claudeDir, 'improvement')); writeFileSync(join(fake.claudeDir, 'improvement', 'state.json'), JSON.stringify({ Explore: lesson, dev: lesson }))
  failThreeTimes(); fake.meta('a1', { agentType: 'Explore', isBuiltIn: true }); for (const [id, type] of [['r1', 'dev'], ['r2', 'Explore']] as const) { troubled(id, true); over(id, type) } fake.meta('r2', { agentType: 'Explore', isBuiltIn: true }); await make(); await app.getHistory()
  await soon(() => expect(board.feedback).toHaveLength(3))
  const shown = async () => ({ feedback: board.feedback, lessons: await app.getLessons() }), all = await shown(); expect(all.lessons).toHaveLength(2)
  const own = <T extends { agentType: string }>(list: T[]) => list.filter((i) => i.agentType === 'dev')
  await app.changeSettings({ hideBuiltIn: true }); expect(await shown()).toEqual({ feedback: own(all.feedback), lessons: own(all.lessons) }); expect(board.feedback).toHaveLength(1); await app.changeSettings({ hideBuiltIn: false }); expect(await shown()).toEqual(all)
}, 20_000)
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
test('one odd summary file does not stop the app', async () => {
  over('done', 'dev'); mkdirSync(join(fake.dataDir, 'summaries', 's9'), { recursive: true })
  writeFileSync(join(fake.dataDir, 'summaries', 's9', 'x.json'), JSON.stringify({ version: 1, logChangedAt: 1, summary: { id: 'x', agentType: 'dev', endedAt: Date.now(), rounds: [null] } })); await make(); expect((await app.getHistory()).map((r) => r.id).sort()).toEqual(['a1', 'done'])
})

/** Another version of the app on the same computer, with everything its screens were told. */
const another = async () => {
  const boards: Board[] = [], told: Settings[] = [], other = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); others.push(other)
  other.onBoard((b) => boards.push(b)); other.onSettings((s) => told.push(s)); await other.start(); await other.getHistory(); await pause(100); told.length = 0
  return { other, told, board: () => boards.at(-1)!, card: () => boards.at(-1)!.projects.flatMap((p) => [...p.running, ...p.finished])[0]! }
}
const settingsFile = () => join(fake.dataDir, 'settings.json')
test("another copy's settings apply here, and each copy says so once", async () => {
  fake.add(fake.log('a1'), says('m1', { output: 50 })); await make(); let own = 0; app.onSettings(() => { own++ }); const { told, card } = await another()
  await app.changeSettings({ tokenLimit: 40 }); await soon(() => expect(card().overLimit).toBe(40)); await pause(1_300); expect(told.map((s) => s.tokenLimit)).toEqual([40]); expect(own).toBe(1)
}, 20_000)
test('an item dismissed in another copy leaves the feedback here', async () => {
  failThreeTimes(); await make(); const { board: theirs } = await another(); await soon(() => expect([board.feedback.length, theirs().feedback.length]).toEqual([1, 1]))
  await app.dismiss(board.feedback[0]!.id, true); await soon(() => expect(theirs().feedback).toEqual([]))
}, 20_000)
test("another copy's rating shows here each time it changes", async () => {
  await make(); const { card } = await another(); for (const rating of ['up', 'down', null] as const) { await app.rate('a1', rating); await soon(() => expect(card().rating).toBe(rating)) }
}, 20_000)
/** Only the timers are made up, and they stand still while files are read. Unlike `vi.waitFor`, this wait doesn't move them on. A look that is still going on has to end first, because only then is the next one set. */
function withMadeUpTimers() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }); onTestFinished(() => { vi.useRealTimers() })
  const turn = () => new Promise((r) => setImmediate(r))
  return async (check: () => unknown, copy = app, ms = 2_000) => { await copy['queue']; await turn(); vi.advanceTimersByTime(ms); for (const end = Date.now() + 10_000; ;) { try { await check(); return } catch (error) { if (Date.now() > end) throw error } await turn() } }
}
test("another copy's changes show here within two seconds of this copy's timers, however slow the computer is", async () => {
  const after2s = withMadeUpTimers()
  over('done'); fake.add(fake.log('a1'), says('m1', { output: 50 })); failThreeTimes(); await make(); await app.getHistory(); const card = () => cards().find((c) => c.id === 'a1')!, elsewhere = new SettingsStore(fake.dataDir), item = board.feedback[0]!
  await elsewhere.change({ tokenLimit: 40 }); await after2s(() => expect(card().overLimit).toBe(40))
  await elsewhere.change({ mascots: { qa: { colour: 'teal' } }, agentNotes: false }); await after2s(() => expect(settings).toMatchObject({ mascots: { qa: { colour: 'teal' } }, agentNotes: false }))
  expect(board.feedback).toContainEqual(item); await elsewhere.change({ dismissed: { [item.id]: true } }); await after2s(() => expect(board.feedback).not.toContainEqual(item))
  await new RatingStore(fake.dataDir).rate('a1', 'qa', 'up'); await after2s(() => expect(card().rating).toBe('up'))
}, 60_000)
test('a mistake in the settings file only stops notes and leaves it alone, until it is put right', async () => {
  fake.add(fake.log('a1'), says('m1', { output: 50 })); await make(); await app.changeSettings({ tokenLimit: 40 }); const { told, card } = await another(); const wrong = '{"tokenLimit": 30,'
  writeFileSync(settingsFile(), wrong); await pause(1_500); expect(told).toMatchObject([{ tokenLimit: 40, agentNotes: false }]); expect(card().overLimit).toBe(40); expect(readFileSync(settingsFile(), 'utf8')).toBe(wrong); expect(readdirSync(fake.dataDir)).not.toContain('settings.damaged.json')
  writeFileSync(settingsFile(), '{"tokenLimit": 30}'); await soon(() => expect(card().overLimit).toBe(30)); expect(told).toMatchObject([{}, { tokenLimit: 30, agentNotes: true }]); expect(told).toHaveLength(2)
}, 20_000)
const chosen = { tokenLimit: 40, agentTokenLimits: { qa: 30 }, mascots: { qa: { body: 'owl' } } }, mistake = '{"tokenLimit": 30,'
test('dismissing an item after a mistake in the settings file keeps every limit and mascot', async () => {
  await make(); await app.changeSettings(chosen); writeFileSync(settingsFile(), mistake); await pause(1_500)
  await app.dismiss('x', true); expect(settings).toMatchObject({ ...chosen, dismissed: ['x'] }); expect(JSON.parse(readFileSync(settingsFile(), 'utf8'))).toMatchObject({ ...chosen, dismissed: ['x'] }); expect(readFileSync(join(fake.dataDir, 'settings.damaged.json'), 'utf8')).toBe(mistake)
}, 20_000)
test('a copy that starts beside a mistake in the settings file leaves it alone, so the others keep their settings', async () => {
  await make(); await app.changeSettings(chosen); writeFileSync(settingsFile(), mistake); await another(); await pause(1_500)
  expect(readFileSync(settingsFile(), 'utf8')).toBe(mistake); expect(readdirSync(fake.dataDir)).not.toContain('settings.damaged.json'); expect(settings).toMatchObject(chosen)
  await app.dismiss('x', true); expect(JSON.parse(readFileSync(settingsFile(), 'utf8'))).toMatchObject({ ...chosen, dismissed: ['x'] }); expect(readFileSync(join(fake.dataDir, 'settings.damaged.json'), 'utf8')).toBe(mistake)
}, 20_000)
test('a mistake that is put right by hand is taken over by every copy', async () => {
  await make(); await app.changeSettings(chosen); writeFileSync(settingsFile(), mistake); const { told } = await another(); await pause(1_300)
  writeFileSync(settingsFile(), JSON.stringify({ ...chosen, tokenLimit: 35 })); await soon(() => { for (const s of [settings, told.at(-1)]) expect(s).toMatchObject({ ...chosen, tokenLimit: 35 }) })
}, 20_000)
test('a change made here while an older file is being read is not undone by it', async () => {
  await make(); const heard: (number | null)[] = []; app.onSettings((s) => heard.push(s.tokenLimit)); const real = SettingsStore.prototype.reload; let held = false
  vi.spyOn(SettingsStore.prototype, 'reload').mockImplementation(async function (this: SettingsStore) { const found = await real.call(this); if (!held) { held = true; await pause(300) } return found })
  mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(settingsFile(), '{"tokenLimit": 30}'); await soon(() => expect(held).toBe(true)); await app.changeSettings({ tokenLimit: 40 }); await pause(1_500); expect(heard).toEqual([30, 40])
}, 20_000)
test('nothing is read after stopping, not even when that happens during the start', async () => {
  const { other } = await another(); app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); let boards = 0; app.onBoard(() => { boards++ }); const starting = app.start(); await Promise.all([app.stop(), other.stop()]); await starting; await pause(100)
  const reads = [vi.spyOn(SettingsStore.prototype, 'stamp'), vi.spyOn(SettingsStore.prototype, 'reload'), vi.spyOn(RatingStore.prototype, 'load')]; boards = 0
  mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(settingsFile(), '{"tokenLimit": 30}'); await pause(1_500); for (const read of reads) { expect(read).not.toHaveBeenCalled(); } expect(boards).toBe(0)
}, 20_000)
test('settings that could not be read for a moment are still taken over', async () => {
  await make(); mkdirSync(fake.dataDir, { recursive: true }); refuse('readFile', ['data', 'settings.json']); writeFileSync(settingsFile(), '{"tokenLimit": 30}'); await soon(() => expect(settings.tokenLimit).toBe(30)); expect(refusalsLeft()).toBe(0)
}, 20_000)
test('a settings file that stays unreadable is tried again less and less often, while a change of it or by the user is taken over at once', async () => {
  withMadeUpTimers(); let clock = Date.now(), second = 0; mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(settingsFile(), '{"tokenLimit": 30}'); const never = 1_000; refuse('readFile', ['data', 'settings.json'], { times: never })
  app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir, now: () => clock }); app.onSettings((s) => { settings = s }); await app.start(); await app.getHistory(); expect(refusalsLeft()).toBe(never - 1)
  /** The next look, a second later. Says whether it read the file. The timer for the one after it is set when it ends. */
  const look = async () => { const before = refusalsLeft(), timer = app['followTimer']; clock += 1_000; second++; vi.advanceTimersByTime(1_000); while (app['followTimer'] === timer) await new Promise((r) => setImmediate(r)); return refusalsLeft() < before }
  const readsUntil = async (end: number) => { const at: number[] = []; while (second < end) if (await look()) at.push(second); return at }
  expect(await readsUntil(50)).toEqual([1, 3, 7, 15, 45]); expect(settings.tokenLimit).toBeNull()
  // Another copy saves something, but the file is still in use.
  await replaceSettings('{"tokenLimit": 35}'); second = 0; expect(await readsUntil(8)).toEqual([1, 2, 4, 8])
  // It is free again, but nothing says so. What the user changes now is saved at once, on top of what is there.
  refuseNothing(); await app.changeSettings({ hideBuiltIn: true }); expect(settings).toMatchObject({ tokenLimit: 35, hideBuiltIn: true })
  await replaceSettings('{"tokenLimit": 40}'); await look(); expect(settings.tokenLimit).toBe(40)
}, 60_000)
test('settings that could not be read at the start are still taken over after a save that failed', async () => {
  mkdirSync(fake.dataDir, { recursive: true }); writeFileSync(settingsFile(), '{"tokenLimit": 30}'); refuse('readFile', ['data', 'settings.json']); await make(); expect(settings.tokenLimit).toBeNull()
  refuse('rename', ['data', 'settings.json'], { code: 'ENOSPC' }); await expect(app.changeSettings({ hideBuiltIn: true })).rejects.toThrow('refused'); await soon(() => expect(settings).toMatchObject({ tokenLimit: 30, hideBuiltIn: false }))
})
/** As another copy does it: a new file in place of the old one. */
const replaceSettings = (text: string) => writePrivately(settingsFile(), text)
test('ratings that stay unreadable are tried again less and less often', async () => {
  withMadeUpTimers(); let clock = Date.now(); await new RatingStore(fake.dataDir).rate('a1', 'qa', 'up'); const never = 1_000; refuse('readFile', ['ratings', 'a1.json'], { times: never })
  app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir, now: () => clock }); await app.start(); await app.getHistory(); expect(refusalsLeft()).toBe(never - 1); const at: number[] = []
  for (let second = 1; second <= 50; second++) { const before = refusalsLeft(), timer = app['followTimer']; clock += 1_000; vi.advanceTimersByTime(1_000); while (app['followTimer'] === timer) await new Promise((r) => setImmediate(r)); if (refusalsLeft() < before) at.push(second) }
  expect(at).toEqual([1, 3, 7, 15, 45])
}, 60_000)
test('a rating that could not be read for a moment stays on the card until it is', async () => {
  await make(); const elsewhere = new RatingStore(fake.dataDir); await elsewhere.rate('a1', 'qa', 'up'); await soon(() => expect(cards()[0]!.rating).toBe('up'))
  const shown: unknown[] = []; app.onBoard((b) => { board = b; shown.push(cards()[0]!.rating) }); refuse('readFile', ['ratings', 'a1.json']); await elsewhere.rate('a1', 'qa', 'down'); await soon(() => expect(cards()[0]!.rating).toBe('down')); expect(refusalsLeft()).toBe(0); expect(shown).not.toContain(null)
}, 20_000)
test('switching notes off is saved and reaches another copy', async () => {
  await make(); const { told } = await another(); for (const on of [false, true]) { await app.changeSettings({ agentNotes: on }); expect(JSON.parse(readFileSync(settingsFile(), 'utf8')).agentNotes).toBe(on); await soon(() => expect(told.at(-1)?.agentNotes).toBe(on)) }
}, 20_000)
test('the board says when to look at ratings again, also for runs that it no longer shows', async () => {
  over('old', 'dev'); await make(); await app.getHistory(); await app.stop()
  // Two days later the run is only in the history.
  const later = Date.now() + 48 * 3_600_000, makeLater = () => { app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir, now: () => later }); app.onBoard((b) => { board = b }); return app.start() }
  await makeLater(); await app.getHistory(); expect(cards()).toEqual([]); const ratingOf = async () => (await app.getDetails('old', []))!.rating, elsewhere = new RatingStore(fake.dataDir)
  let at = board.detailsAt; const changes = async () => { await soon(() => expect(board.detailsAt).not.toBe(at)); at = board.detailsAt }
  await elsewhere.rate('old', 'dev', 'up'); await changes(); expect(await ratingOf()).toBe('up'); await elsewhere.rate('old', 'dev', null); await changes(); expect(await ratingOf()).toBeUndefined()
  await app.rate('old', 'down'); await changes(); expect(await ratingOf()).toBe('down')
  // Nothing else counts, but an engine that starts again does: it may have missed one.
  await app.changeSettings({ tokenLimit: 5 }); expect(board.detailsAt).toBe(at); await app.stop(); await makeLater(); expect(board.detailsAt).not.toBe(at)
}, 20_000)

const finish = () => fake.add(fake.log('a1'), says('m5', { tool: 'SubagentHandback', input: { message: 'Done' } }))
const lessons = () => board.feedback.filter((i) => i.fromAgent)
test('a note and a lesson give a suggestion once the run is over, and it outlives the log', async () => {
  troubled('a1', true); await make(); await soon(() => expect(board.feedback).toHaveLength(1)); expect(lessons()).toEqual([])
  finish(); await soon(() => expect(lessons()).toMatchObject([{ label: 'Instructions', agentType: 'qa', what: 'Say how to run the tests.', evidence: [{ runId: 'a1', callIds: ['t-m3'] }] }]))
  await app.stop(); rmSync(fake.log('a1')); await make(); await soon(() => expect(lessons()).toHaveLength(1))
})
test('the same log without the note row gives no suggestion', async () => {
  troubled('a1', false); finish(); await make(); await soon(() => expect(cards()).toMatchObject([{ status: 'finished' }]))
  expect(await app.getHistory()).toHaveLength(1); expect(lessons()).toEqual([])
})
const complete = (id: string) => fake.add(fake.log(id), says(`h-${id}`, { tool: 'SubagentHandback', input: { message: 'All fixed' } }))
const places = () => { const p = board.projects[0]!; return { running: p.running.map((c) => [c.id, c.status, c.progress]), finished: p.finished.map((c) => c.id), count: board.runningCount } }
test('an agent that finishes shows 100% complete for two seconds, and then goes to the finished ones', async () => {
  over('a2'); await make(); expect(places()).toEqual({ running: [['a1', 'working', null]], finished: ['a2'], count: 1 })
  complete('a1'); await soon(() => expect(places()).toEqual({ running: [['a1', 'finished', 100]], finished: ['a2'], count: 0 })); const at = Date.now(); expect(board.projects[0]!.running[0]!.activity).toBe('100% complete')
  await app.changeSettings({ tokenLimit: 40 }); expect(places().running).toHaveLength(1)
  await soon(() => expect(places()).toEqual({ running: [], finished: expect.arrayContaining(['a1', 'a2']), count: 0 })); expect(Date.now() - at).toBeGreaterThan(1_500); expect(Date.now() - at).toBeLessThan(3_500)
}, 15_000)
test('one that was stopped at the limit shows that for a moment too, also when only another session has an agent at work', async () => {
  const other = new FakeClaude('s2'), project = join(fake.claudeDir, 'projects', '-work-my-app', 's2', 'subagents'); mkdirSync(project, { recursive: true }); other.remove()
  writeFileSync(join(project, 'agent-b1.meta.json'), JSON.stringify({ agentType: 'qa', isBuiltIn: false, description: 'x' })); fake.add(join(project, 'agent-b1.jsonl'), user('go'))
  await make(); fake.add(fake.log('a1'), says('last', { tool: 'Bash' }), stoppedAtLimit('t-last')); const a1 = () => board.projects[0]!.running.find((c) => c.id === 'a1')
  await soon(() => expect(a1()).toMatchObject({ status: 'stopped', over: true, stoppedAtLimit: true })); expect(a1()!.activity).not.toContain('100%'); await pause(2_500); expect(a1()).toBeUndefined()
}, 15_000)
test('one that was stopped goes at once, and one that gets another request in that moment is simply at work again', async () => {
  fake.meta('a2'); fake.add(fake.log('a2'), user('go')); await make(); const seen = vi.fn(); app.onBoard((b) => { board = b; seen(places().running) })
  fake.meta('a2', { stoppedByUser: true }); await soon(() => expect(places().finished).toEqual(['a2'])); expect(seen.mock.calls.flat(2).filter(([id, status]) => id === 'a2' && status !== 'working')).toEqual([])
  complete('a1'); await soon(() => expect(places().running).toEqual([['a1', 'finished', 100]])); fake.add(fake.log('a1'), user('more', Date.now() + 1)); await soon(() => expect(places()).toMatchObject({ running: [['a1', 'working', null]], count: 1 }))
  await pause(2_200); expect(places()).toMatchObject({ running: [['a1', 'working', null]], count: 1 })
}, 15_000)
test('one that finishes twice in that moment shows it for two seconds after the second time', async () => {
  await make(); complete('a1'); await soon(() => expect(places().running).toEqual([['a1', 'finished', 100]])); await pause(900)
  fake.add(fake.log('a1'), user('more', Date.now() + 1)); await soon(() => expect(places().running).toEqual([['a1', 'working', null]])); fake.add(fake.log('a1'), says('again', { at: Date.now() + 2, tool: 'SubagentHandback', input: { message: 'Now too' } })); await soon(() => expect(places().running).toEqual([['a1', 'finished', 100]]))
  await pause(1_400); expect(places().running).toEqual([['a1', 'finished', 100]]); await soon(() => expect(places()).toMatchObject({ running: [], finished: ['a1'] }))
}, 15_000)
test('nothing comes after the app has stopped, also when an agent has just finished', async () => {
  await make(); complete('a1'); await soon(() => expect(places().running).toEqual([['a1', 'finished', 100]])); const last = board; await app.stop()
  // A stopped app doesn't tell its listener, so look at whether it still looks.
  const look = vi.spyOn((app as unknown as { engine: { getState(): unknown } }).engine, 'getState'); await pause(2_300); expect(look).not.toHaveBeenCalled(); expect(board).toBe(last)
}, 15_000)
