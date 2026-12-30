import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { readCustomAgents } from '../src/agents.js'
import { readLessons } from '../src/lessons.js'
import { RatingStore } from '../src/ratings.js'
import { canLink, expectMode } from './helpers.js'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'readers-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const put = (path: string, text: string) => { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), text) }

test('ratings are kept per run, can be changed and taken back', async () => {
  const store = new RatingStore(join(dir, 'data')); expect(await store.load()).toEqual(new Map())
  await store.rate('a1', 'qa', 'up'); await store.rate('b', 'qa', 'up'); await store.rate('a1', 'qa', 'down'); await store.rate('b', 'qa', null); await store.rate('never', 'qa', null)
  expect(await new RatingStore(join(dir, 'data')).load()).toEqual(new Map([['a1', { agentType: 'qa', rating: 'down' }]])); expectMode(join(dir, 'data', 'ratings', 'a1.json'), 0o600)
})
test('a rating cannot be written outside its folder, and odd files are ignored', async () => {
  const store = new RatingStore(join(dir, 'data')); await store.rate('../../escape', 'qa', 'up'); expect(existsSync(join(dir, 'escape.json'))).toBe(false); expect(readdirSync(dir)).toEqual(['data']); expect([...(await store.load()).keys()]).toEqual(['../../escape'])
  put('data/ratings/x.json', '{'); put('data/ratings/y.json', '{"runId":"y","agentType":"qa","rating":"maybe"}'); put('data/ratings/z.json', 'null'); expect((await store.load()).size).toBe(1)
})
test('reads agents of the user and of each project, once per name', async () => {
  put('claude/agents/one.md', '---\nname: first\ndescription: name: wrong\n---\nname: also wrong'); put('claude/agents/two.md', 'No header\nname: wrong'); put('claude/agents/three.md', '---\r\nname: "quoted"\r\n---'); put('claude/agents/notes.txt', '---\nname: no\n---')
  put('work/.claude/agents/four.md', "---\nname: 'mine'\n---"); put('work/.claude/agents/one.md', '---\nname: first\n---'); const found = await readCustomAgents(join(dir, 'claude'), [join(dir, 'work'), join(dir, 'missing')])
  expect(found.map((a) => a.name).sort()).toEqual(['first', 'mine', 'quoted', 'two']); for (const a of found) expect(Math.abs(a.addedAt - Date.now())).toBeLessThan(60_000)
  expect(await readCustomAgents(join(dir, 'missing'), [])).toEqual([])
})
const found = async (project = 'work') => (await readCustomAgents(join(dir, 'claude'), [join(dir, project)])).map((a) => a.name)
test('agent files count up to 256 KB', async () => {
  const start = '---\nname: dev\n---\n', most = 256 * 1024 - start.length; put('work/.claude/agents/a.md', start + 'x'.repeat(most)); expect(await found()).toEqual(['dev'])
  put('work/.claude/agents/a.md', start + 'x'.repeat(most + 1)); expect(await found()).toEqual([])
})
test.skipIf(!canLink)("in the user's own agents folder a link may lead anywhere, to a file of up to 256 KB; in a project's it may not", async () => {
  const start = '---\nname: big\n---\n'; put('dotfiles/dev.md', '---\nname: dev\n---\nmine'); put('dotfiles/big.md', start + 'x'.repeat(256 * 1024 - start.length + 1)); mkdirSync(join(dir, 'dotfiles', 'folder'))
  const linkAll = (agents: string) => { mkdirSync(join(dir, agents), { recursive: true }); for (const [to, name] of [['dev.md', 'dev.md'], ['big.md', 'big.md'], ['folder', 'folder.md'], ['nowhere.md', 'nowhere.md']] as const) symlinkSync(join(dir, 'dotfiles', to), join(dir, agents, name), 'file') }
  linkAll('work/.claude/agents'); expect(await found()).toEqual([]); linkAll('claude/agents'); expect(await found()).toEqual(['dev'])
})
const DEV = '---\nname: dev\n---\nmine'
/** Works everywhere, also on Windows without special rights. */
const linkFolder = (to: string, at: string) => { mkdirSync(join(dir, at, '..'), { recursive: true }); symlinkSync(join(dir, to), join(dir, at), 'junction') }
test.skipIf(!canLink)('in a project a link counts only when it leads to a file in the same agents folder', async () => {
  put('private/key.md', '---\nname: key\n---'); put('work/.claude/agents/real.md', DEV); put('work/.claude/agents-old/other.md', '---\nname: other\n---')
  const link = (to: string, name: string) => symlinkSync(join(dir, to), join(dir, 'work', '.claude', 'agents', name), 'file'); link('private/key.md', 'key.md'); link('work/.claude/agents-old/other.md', 'other.md'); link('work/.claude/agents/real.md', 'also.md'); link('nowhere.md', 'nowhere.md')
  expect(await found()).toEqual(['dev'])
})
test.each([['agents', 'elsewhere/agents', 'work/.claude/agents'], ['.claude', 'elsewhere', 'work/.claude']])("a project's %s folder that leads out of the project gives no agents", async (_, to, at) => {
  put('elsewhere/agents/dev.md', DEV); linkFolder(to, at); expect(await found()).toEqual([])
})
test('a folder outside the project whose name starts like that of the project is outside', async () => {
  put('work-private/agents/dev.md', DEV); linkFolder('work-private/agents', 'work/.claude/agents'); expect(await found()).toEqual([])
})
test('a link to another folder of the same project gives its agents, also when the project is reached through a link', async () => {
  put('work/team/agents/dev.md', DEV); linkFolder('work/team/agents', 'work/.claude/agents'); expect(await found()).toEqual(['dev']); linkFolder('work', 'short'); expect(await found('short')).toEqual(['dev'])
})
test('a project that is reached through a link gives its agents', async () => { put('work/.claude/agents/dev.md', DEV); linkFolder('work', 'short'); expect(await found('short')).toEqual(['dev']) })
test('a project in the network, as a log could name one, is not looked at', async () => {
  put('work/.claude/agents/dev.md', DEV); const path = join(dir, 'work'); expect(await readCustomAgents(join(dir, 'claude'), [path])).toHaveLength(1)
  for (const at of [`/${path}`, `/${path.replaceAll('/', '\\')}`, `\\\\${path}`, `\\/${path}`]) expect(await readCustomAgents(join(dir, 'claude'), [at]), at).toEqual([])
})
test("the user's own agents folder may be a link to anywhere", async () => { put('elsewhere/agents/dev.md', DEV); linkFolder('elsewhere/agents', 'claude/agents'); expect(await found()).toEqual(['dev']) })
test('reads lessons and scores, leaving out retired and impossible ones', async () => {
  put('improvement/state.json', JSON.stringify({ qa: { scores: { r1: 4, r2: 0, r3: 6, r4: '5', r5: 1 }, keys: { a: { kind: 'strength', lesson: 'Good', status: 'active' }, b: { kind: 'weakness', lesson: 'Bad', status: 'watching' }, c: { kind: 'weakness', lesson: 'Old', status: 'retired' }, d: { kind: 'odd', lesson: 'x', status: 'active' }, e: null } }, odd: 5, empty: {} }))
  expect(await readLessons(dir)).toEqual({ scores: [{ agentType: 'qa', value: 4, from: 'lesson' }, { agentType: 'qa', value: 1, from: 'lesson' }], lessons: [{ agentType: 'qa', score: { average: 2.5, count: 2 }, lessons: [{ kind: 'strength', text: 'Good' }, { kind: 'weakness', text: 'Bad' }] }] })
})
test.each(['{', '[]', 'null', '3'])('an odd lessons file (%s) gives nothing', async (text) => { put('improvement/state.json', text); expect(await readLessons(dir)).toEqual({ scores: [], lessons: [] }) })
test('no lessons file gives nothing', async () => { expect(await readLessons(dir)).toEqual({ scores: [], lessons: [] }) })
