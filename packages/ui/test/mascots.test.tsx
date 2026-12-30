// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FRAMES, onBeat, onTick } from '../src/mascots/clock.js'
import { ACTIVITIES } from '../src/mascots/activities.js'
import { BODIES } from '../src/mascots/bodies.js'
import { ACCESSORIES, COLOURS, GENERATED_BODIES, lookOf, looksFor, poseOf } from '../src/mascots/looks.js'
import { drawFrame, Mascot } from '../src/mascots/Mascot.js'
import { HEIGHT, WIDTH } from '../src/mascots/pixels.js'

test.each([
  ['fullstack-engineer', 'beaver', 'blue', 'hammer'], ['task-checker', 'owl', 'green', 'clipboard'], ['qa-bug-hunter', 'frog', 'red', 'net'],
  ['sales-marketing-master', 'parrot', 'yellow', 'megaphone'], ['security-auditor', 'armadillo', 'steel', 'torch'], ['ux-ui-designer', 'chameleon', 'pink', 'easel'],
  ['improvement-master', 'ox', 'purple', 'weights'], ['devops-engineer', 'octopus', 'teal', 'servers'], ['solution-architect', 'bear', 'white', 'chocolate'],
  ['general-purpose', 'raccoon', 'lime', 'fishing'],
])('%s is a %s in %s with a %s', (name, body, colour, activity) => expect(lookOf(name)).toEqual({ body, colour, accessory: 'none', activity }))

const names = Array.from({ length: 200 }, (_, i) => `made-up-agent-${i}`)
test('a generated look depends on the name alone and never changes', () => {
  expect(lookOf('growth-marketer')).toMatchInlineSnapshot(`
    {
      "accessory": "cap",
      "activity": "potion",
      "body": "cat",
      "colour": "red",
    }
  `)
  expect(lookOf('growth-marketer')).toEqual(lookOf('growth-marketer'))
})
test('generated looks use every body', () => {
  const count = (b: string) => names.filter((n) => lookOf(n).body === b).length
  for (const b of GENERATED_BODIES) expect(count(b), b).toBeGreaterThanOrEqual(10)
})
test.each(['', '__proto__', 'constructor', 'x'.repeat(10_000), '🦊'])('the odd name %j gets a normal look', (name) => {
  const look = lookOf(name)
  expect(BODIES).toHaveProperty(look.body); expect(COLOURS).toHaveProperty(look.colour); expect(ACCESSORIES).toContain(look.accessory); expect(ACTIVITIES).toHaveProperty(look.activity)
})
test('a choice by the user wins, and an unknown one is ignored', () => {
  expect(lookOf('qa-bug-hunter', { colour: 'teal', activity: 'nonsense' } as never)).toEqual({ body: 'frog', colour: 'teal', accessory: 'none', activity: 'net' })
})
test('visible agents never look alike, and only the later one changes', () => {
  const looks = looksFor(names.slice(0, 40), {})
  const seen = [...looks.values()].map((l) => `${l.body} ${l.colour}`)
  expect(new Set(seen).size).toBe(40)
  expect(looks.get(names[0]!)).toEqual(lookOf(names[0]!))
})
test('statuses map to poses', () => {
  expect(['working', 'long-step', 'quiet', 'ended', 'failed', 'stopped', 'finished'].map((s) => poseOf(s as never))).toEqual(['working', 'working', 'quiet', 'quiet', 'failed', 'stopped', 'finished'])
})

function lab(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92)) as [number, number, number]
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)] as const
}
const looksLike = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]!))
test('no creature or prop comes near the terracotta of Claude', () => {
  const used = new Set<string>(Object.values(COLOURS).flat())
  for (const body of Object.keys(BODIES)) for (const activity of Object.keys(ACTIVITIES)) for (const pose of ['working', 'finished'] as const) for (const c of drawFrame({ body, colour: 'blue', accessory: 'none', activity } as never, pose, 0).colours()) used.add(c)
  for (const c of used) expect(looksLike(c, '#D97757'), c).toBeGreaterThan(25)
})
test('every drawing is 12 wide and at most as high as the picture', () => {
  for (const [name, { half }] of Object.entries(BODIES)) { expect(half.every((r) => r.length === 12), name).toBe(true); expect(half.length).toBeLessThanOrEqual(HEIGHT) }
})
test('every creature, activity and accessory draws in every pose, and moves while working', () => {
  for (const body of Object.keys(BODIES)) for (const pose of ['working', 'quiet', 'failed', 'stopped', 'finished'] as const) expect(drawFrame({ body, colour: 'blue', accessory: 'cap', activity: 'net' } as never, pose, 3).count(), body).toBeGreaterThan(150)
  for (const activity of Object.keys(ACTIVITIES)) {
    const frames = Array.from({ length: FRAMES }, (_, i) => drawFrame({ body: 'cat', colour: 'red', accessory: 'none', activity } as never, 'working', i).key())
    expect(new Set(frames).size, activity).toBeGreaterThanOrEqual(4)
  }
})

let hidden = false, reduced = false
beforeEach(() => {
  hidden = reduced = false; vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'))
  vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: reduced && q.includes('reduce'), addEventListener() {}, removeEventListener() {} }) as never)
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })
const setHidden = (v: boolean) => { hidden = v; document.dispatchEvent(new Event('visibilitychange')) }

test('all mascots share one timer, which stops when nobody uses it', () => {
  const { unmount } = render(<>{Array.from({ length: 10 }, (_, i) => <Mascot key={i} look={lookOf(`a${i}`)} pose="working" />)}</>)
  expect(vi.getTimerCount()).toBe(1); unmount(); expect(vi.getTimerCount()).toBe(0)
})
test('a still mascot uses no timer', () => { render(<Mascot look={lookOf('a')} pose="finished" still />); expect(vi.getTimerCount()).toBe(0) })
test('the clock ticks 4 times a second, pauses while hidden and goes on after', () => {
  const tick = vi.fn(); const stop = onTick(tick)
  vi.advanceTimersByTime(1_000); expect(tick).toHaveBeenCalledTimes(4)
  act(() => setHidden(true)); vi.advanceTimersByTime(1_000); expect(tick).toHaveBeenCalledTimes(4); expect(vi.getTimerCount()).toBe(0)
  act(() => setHidden(false)); vi.advanceTimersByTime(500); expect(tick).toHaveBeenCalledTimes(6); stop()
})
test('nothing moves when the system asks for less motion', () => {
  reduced = true; const tick = vi.fn(); const stop = onTick(tick); vi.advanceTimersByTime(1_000)
  expect(tick).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0); stop()
})
test('numbers keep counting when the system asks for less motion', () => {
  reduced = true; const beat = vi.fn(), tick = vi.fn(); const stops = [onBeat(beat), onTick(tick)]; vi.advanceTimersByTime(1_000)
  expect(beat).toHaveBeenCalledTimes(4); expect(tick).not.toHaveBeenCalled(); stops.forEach((stop) => stop()); expect(vi.getTimerCount()).toBe(0)
})
test('is hidden from screen readers and has whole pixels', () => {
  const mascot = render(<Mascot look={lookOf('a')} pose="working" />).container.querySelector<HTMLElement>('.mascot')!
  expect(mascot.getAttribute('aria-hidden')).toBe('true'); expect([mascot.style.width, mascot.style.height]).toEqual([`${WIDTH * 2}px`, `${HEIGHT * 2}px`])
})
test('a working mascot moves along its film strip, a still one does not', () => {
  const { container } = render(<><Mascot look={lookOf('a')} pose="working" /><Mascot look={lookOf('a')} pose="working" still /></>)
  const [moving, still] = [...container.querySelectorAll<HTMLElement>('.mascot')]; const at = () => [moving!, still!].map((m) => (m.firstChild as HTMLElement).style.transform)
  const before = at(); vi.advanceTimersByTime(250); const after = at(); vi.advanceTimersByTime(250)
  expect(after[0]).not.toBe(at()[0]); expect(after[1]).toBe(before[1])
})
test('mascots are out of step, so they do not all blink at once', () => {
  const { container } = render(<>{names.slice(0, 8).map((n) => <Mascot key={n} look={lookOf(n)} pose="working" />)}</>); vi.advanceTimersByTime(250)
  expect(new Set([...container.querySelectorAll<HTMLElement>('.mascot > span')].map((m) => m.style.transform)).size).toBeGreaterThan(3)
})
test('a chosen look never changes, and others make room for it', () => {
  const chosen = { b: { body: 'owl', colour: 'green' }, c: { body: 'owl', colour: 'green' } } as const; const looks = looksFor(['task-checker', 'b', 'c'], chosen)
  expect([looks.get('b'), looks.get('c')]).toEqual([expect.objectContaining(chosen.b), expect.objectContaining(chosen.c)]); expect(looks.get('task-checker')!.colour).not.toBe('green')
})
