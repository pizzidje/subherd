import { describe, expect, test } from 'vitest'
import { drawFrame } from '../../ui/src/mascots/draw.js'
import { BODIES, type BodyName } from '../../ui/src/mascots/bodies.js'
import { COLOURS, looksFor, type Look, type Pose } from '../../ui/src/mascots/looks.js'
import { smallMascot, type Small } from '../src/mascots.js'

const POSES: Pose[] = ['working', 'quiet', 'failed', 'stopped', 'finished']
const look = (body: BodyName, over: Partial<Look> = {}): Look => ({ body, colour: 'blue', accessory: 'cap', activity: 'net', ...over })
const NAMES = Object.keys(BODIES) as BodyName[]
/** Where two pictures differ, as "x y". */
const changes = (a: Small, b: Small) => a.flatMap((row, y) => row.flatMap((c, x) => (c === b[y]![x] ? [] : [`${x} ${y}`])))
const letters = (picture: Small) => { const names = new Map<string | undefined, string>([[undefined, '.']]); return picture.map((r) => r.map((c) => { if (!names.has(c)) names.set(c, 'abcdefghij'[names.size - 1]!); return names.get(c) }).join('')) }

test('there are 18 creatures', () => expect(NAMES).toHaveLength(18))
describe.each(NAMES)('%s', (name) => {
  const small = (pose: Pose = 'working', frame: 0 | 1 = 0) => smallMascot(look(name), pose, frame)

  test('is 12 x 12 and its left half mirrors the right, in every pose', () => {
    for (const pose of POSES) for (const frame of [0, 1] as const) {
      const picture = small(pose, frame)
      expect([picture.length, ...new Set(picture.map((r) => r.length))]).toEqual([12, 12])
      for (const row of picture) expect([...row].reverse()).toEqual(row)
      expect(picture.at(-1)!.some(Boolean), 'stands on the ground').toBe(true)
    }
  })
  test('has two eyes that differ from what is around them', () => {
    const picture = small(), ink = BODIES[name].brightEyes ? '#FFFFFF' : '#1B2030'
    // The eyes are the only pixels that change when it closes or squeezes them.
    const eyes = changes(picture, small('quiet')).map((at) => at.split(' ').map(Number) as [number, number])
    expect(eyes).toHaveLength(2)
    for (const [x, y] of eyes) {
      expect([picture[y]![x], picture[y + 1]![x]]).toEqual([ink, ink])
      const around = [picture[y - 1]![x], ...[0, 1].flatMap((d) => [picture[y + d]![x - 1], picture[y + d]![x + 1]])]
      expect(around.filter((c) => c === ink).length, `${x} ${y}`).toBeLessThanOrEqual(1)
    }
  })
  test('sinks one row lower while working', () => {
    const [up, down] = [small('working', 0), small('working', 1)]
    const eyes = Number(changes(up, small('quiet', 0))[0]!.split(' ')[1])
    for (let y = 0; y <= eyes + 1; y++) expect(down[y + 1]).toEqual(up[y])
    expect(down[0]!.every((c) => c === undefined)).toBe(true); expect(down.at(-1)).toEqual(up.at(-1))
  })
  test('stands still when stopped, and only then', () => {
    expect(small('stopped', 0)).toEqual(small('stopped', 1))
    for (const pose of POSES.filter((p) => p !== 'stopped')) expect(small(pose, 0), pose).not.toEqual(small(pose, 1))
  })
  test('has other eyes in every pose', () => {
    const seen = POSES.filter((p) => p !== 'stopped').map((pose) => JSON.stringify(small(pose, 0)))
    expect(new Set(seen).size).toBe(4)
  })
})

test('creatures can be told apart by shape alone', () => expect(new Set(NAMES.map((n) => letters(smallMascot(look(n), 'working', 0)).join('\n'))).size).toBe(18))
test('the beaver, for one', () => {
  expect(letters(smallMascot(look('beaver'), 'working', 0))).toMatchInlineSnapshot(`
    [
      "............",
      ".aabbbbbbaa.",
      ".bbbbbbbbbb.",
      ".bbcbbbbcbb.",
      ".bbcbccbcbb.",
      ".bbddccddbb.",
      ".bdddeedddb.",
      ".bddccccddb.",
      ".bbbbbbbbbb.",
      "bbffffffffbb",
      "abffffffffba",
      ".bbb....bbb.",
    ]
  `)
})
test('an agent has the same creature in the same colours as in the desktop app', () => {
  const names = ['my-bug-finder', 'writer', 'launch-planner', 'web-fetch', 'made-up']
  for (const [name, l] of looksFor(names, { 'web-fetch': { body: 'whale', colour: 'lime' } })) {
    const small = new Set(smallMascot(l, 'working', 0).flat().filter((c) => c !== undefined)), big = drawFrame({ ...l, accessory: 'none' }, 'working', 0).colours()
    expect(small, name).toContain(COLOURS[l.colour][0])
    for (const c of small) expect(big, `${name} ${c}`).toContain(c)
  }
})
test('hats and tools are too small to draw', () => expect(smallMascot(look('cat'), 'working', 0)).toEqual(smallMascot(look('cat', { accessory: 'none', activity: 'drum' }), 'working', 0)))
