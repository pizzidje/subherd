import { DEFAULT_SETTINGS, type Card, type Settings } from '@subherd/engine/browser'
import { expect, test } from 'vitest'
import { board, card, finished, NOW } from '../../ui/test/made-up.js'
import { LimitNotices } from '../src/limit-notices.js'

/** The notices for each of these boards, one after the other. */
function told(boards: Card[][], over: Partial<Settings> = {}) {
  const notices = new LimitNotices(), settings = { ...DEFAULT_SETTINGS, ...over }
  return boards.map((cards) => notices.look({ connection: 'live', settings, board: board([{ name: 'shop', running: cards.filter((c) => !c.over), finished: cards.filter((c) => c.over) }]) }, NOW))
}
const calm = card(), heavy = card({ overLimit: 200_000 }), LIMIT = { runId: 'a1', title: 'my-bug-finder passed your 200k limit', body: 'It has used 500k tokens.' }

test('a run that passes its limit gives one notice', () => expect(told([[calm], [heavy], [heavy], [calm], [heavy]])).toEqual([[], [LIMIT], [], [], []]))
test('a run that was over already when the app started gives none', () => expect(told([[heavy], [heavy]])).toEqual([[], []]))
test('it says when the agent was stopped, and promises nothing before', () => {
  expect(told([[], [heavy]], { stopAtLimit: true })[1]).toEqual([LIMIT])
  expect(told([[], [finished({ overLimit: 200_000, status: 'stopped', stoppedAtLimit: true })]], { stopAtLimit: true })[1]).toEqual([{ ...LIMIT, body: 'It has used 500k tokens and was stopped.' }])
})
test('far more than usual gives one too, and the limit still counts after it', () => {
  const unusual = card({ usual: 60_000 }), both = card({ usual: 60_000, overLimit: 200_000 })
  expect(told([[], [unusual], [unusual], [both], [both]])).toEqual([[], [{ runId: 'a1', title: 'my-bug-finder uses more than usual', body: '210k tokens so far. It normally uses about 60k.' }], [], [LIMIT], []])
  expect(told([[], [both], [both], [unusual]])).toEqual([[], [LIMIT], [], []])
})
test('the usual use counts from three times on, and is no news when it only becomes known now', () => {
  expect(told([[], [card({ usual: 70_000 })]])[1]).toHaveLength(1); expect(told([[], [card({ usual: 70_001 })]])[1]).toEqual([]); const late = card({ usual: 60_000 }); expect(told([[calm], [calm], [late], [late]])).toEqual([[], [], [], []])
})
test('a raised limit counts again, a lowered one does not', () => {
  const at = (overLimit: number | null) => [card({ overLimit })]; expect(told([at(null), at(200_000), at(null), at(400_000), at(100_000), at(400_000)]).map((n) => n.length)).toEqual([0, 1, 0, 1, 0, 0])
})
test('two sessions with an agent of the same ID give one each', () => expect(told([[], [heavy], [heavy, card({ overLimit: 200_000, sessionId: 'other' })]]).map((n) => n.length)).toEqual([0, 1, 1]))
test('switched off gives none, also not later for what happened meanwhile', () => {
  expect(told([[], [heavy]], { notify: false })).toEqual([[], []]); const notices = new LimitNotices(), look = (cards: Card[], notify: boolean) => notices.look({ connection: 'live', settings: { ...DEFAULT_SETTINGS, notify }, board: board([{ name: 'x', running: cards }]) }, NOW)
  look([], false); look([heavy], false); expect(look([heavy], true)).toEqual([])
})
test('hidden built-in agents and runs that ended long ago give none', () => {
  expect(told([[], [card({ overLimit: 1, isBuiltIn: true })]], { hideBuiltIn: true })[1]).toEqual([]); expect(told([[], [finished({ overLimit: 1, endedAt: NOW - 61_000 })]])[1]).toEqual([])
})
test('many at once become one', () => expect(told([[], ['a', 'b', 'c', 'd'].map((id) => card({ id, overLimit: 1 }))])[1]).toEqual([{ title: '4 agents use a lot of tokens', body: 'They passed your limit, or what they normally use.' }]))
test("only a name without commands, and nothing of the task", () => {
  const [, [notice]] = told([[], [card({ agentType: `\u202eevil\x1b[2J${'x'.repeat(100)}`, title: 'SECRET', activity: 'SECRET', overLimit: 1 })]]); expect(JSON.stringify(notice)).not.toMatch(/SECRET|\\u001b|\u202e/); expect(notice!.title.length).toBeLessThan(80)
})
test('nothing before the board and the settings are there', () => expect(new LimitNotices().look({ connection: 'starting' })).toEqual([]))
