import type { Pixels } from './pixels.js'

/**
 * What a creature does while its agent works. `x` is where the creature stands, 3 leaves room for something at its right side.
 * `draw` runs after the creature, for each of 16 frames. `arm` draws an arm from its right shoulder, or its left one.
 */
export interface Activity {
  x: number
  draw(p: Pixels, frame: number, arm: (x: number, y: number, left?: boolean) => void): void
  /** Drawn before the creature. */
  behind?(p: Pixels, frame: number): void
}

const SIDE = 3
const CENTRE = 14
const FLOOR = 33

const WHITE = '#FFFFFF', PAPER = '#F4F1E4', INK = '#4A4F5A', STEEL = '#AEB6C4', IRON = '#6B7383', WOOD = '#9A7B4F', LIGHT_WOOD = '#D2B77C'
const YELLOW = '#FFD84D', GREEN = '#3CD070', BLUE = '#4AA3FF', DEEP_BLUE = '#1F5FBF', PINK = '#FF6FAE', TEAL = '#35CFC6', BROWN = '#5E3B22', VIOLET = '#8F7BFF'

const wave = (frame: number, period = 16) => Math.sin((frame / period) * Math.PI * 2)

const hammer: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const t = f % 8
    const hit = t === 4 || t === 5
    const gap = hit ? 0 : t < 4 ? 1 : 0
    p.rect(36, 27, 11, 7, YELLOW)
    p.rect(38, 29, 2, 2, WHITE)
    p.rect(36, 20 - gap, 11, 7, TEAL)
    p.rect(38, 22 - gap, 2, 2, WHITE)
    const [x, y] = hit ? [37, 16] : t === 3 || t === 6 ? [35, 11] : [31, 7]
    arm(29, hit ? 21 : 18)
    p.line(29, hit ? 20 : 18, x + 1, y + 2, LIGHT_WOOD, 2)
    if (hit) p.rect(x, y, 8, 4, STEEL)
    else p.rect(x - 2, y - 2, 6, 5, STEEL)
    if (t === 4) for (const [i, j] of [[33, 17], [48, 16], [49, 21]] as const) p.rect(i, j, 2, 1, YELLOW)
  },
}

const clipboard: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const done = Math.floor(f / 4)
    p.rect(33, 9, 17, 23, WOOD)
    p.rect(35, 12, 13, 18, PAPER)
    p.rect(38, 7, 7, 4, STEEL)
    for (let i = 0; i < 3; i++) {
      const y = 14 + i * 5
      p.rect(41, y + 1, 6, 1, STEEL)
      if (i < done || (i === done && f % 4 > 1)) {
        p.set(36, y + 1, GREEN); p.set(37, y + 2, GREEN); p.set(38, y + 1, GREEN); p.set(39, y, GREEN); p.set(37, y + 1, GREEN); p.set(38, y, GREEN)
      }
    }
    const y = Math.min(14 + done * 5, 24) + (f % 2)
    arm(30, y + 5)
    p.line(31, y + 5, 36, y + 1, YELLOW)
  },
}

const net: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const bugX = 41 + Math.round(wave(f) * 6), bugY = 12 + Math.round(wave(f, 8) * 4)
    const x = 39 + Math.round(wave(f + 14) * 4), y = 15 + Math.round(wave(f + 6, 8) * 3)
    arm(29, 21)
    p.line(29, 21, x - 4, y + 4, LIGHT_WOOD)
    for (let a = 0; a < 24; a++) p.set(x + Math.cos((a * Math.PI) / 12) * 5, y + Math.sin((a * Math.PI) / 12) * 4, STEEL)
    for (let j = 1; j < 8; j++) for (let i = -4 + Math.ceil(j / 2); i <= 4 - Math.ceil(j / 2); i++) if ((i + j) % 2 === 0) p.set(x + i, y + 4 + j, STEEL)
    p.rect(bugX, bugY, 3, 2, GREEN)
    p.set(bugX + 3, bugY, INK)
    p.rect(bugX + (f % 2), bugY - 1 - (f % 2), 2, 1, WHITE)
  },
}

const megaphone: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const shake = f % 4 === 1 ? 1 : 0
    arm(29, 23)
    p.rect(26, 18 + shake, 3, 4, STEEL)
    for (let i = 0; i < 9; i++) p.rect(29 + i, 17 - Math.floor(i / 2) + shake, 1, 6 + 2 * Math.floor(i / 2), i > 6 ? WHITE : PINK)
    p.rect(30, 23 + shake, 2, 3, STEEL)
    const loud = Math.floor(f / 2) % 4
    for (let i = 0; i < loud; i++) {
      const x = 40 + i * 4, h = 3 + i * 3
      p.rect(x, 20 - h, 1, h * 2, YELLOW)
      p.set(x - 1, 19 - h, YELLOW)
      p.set(x - 1, 20 + h, YELLOW)
    }
  },
}

const torch: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const sweep = wave(f) * 7
    for (let x = 36; x < 52; x++) {
      const half = 2 + (x - 36) * 0.45, y = 20 + (sweep * (x - 34)) / 17
      for (let j = Math.ceil(y - half); j <= y + half; j++) if (j < FLOOR && (x + j) % 2 === 0) p.set(x, j, '#FFF0A0')
    }
    arm(29, 21)
    p.rect(28, 19, 5, 3, IRON)
    p.rect(33, 18, 2, 5, STEEL)
    p.rect(35, 18, 1, 5, YELLOW)
    if (f > 5 && f < 11) p.rect(48, 27 + (f % 2), 2, 1, WHITE)
  },
}

const easel: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    p.line(36, 24, 33, FLOOR, WOOD)
    p.line(46, 24, 49, FLOOR, WOOD)
    p.rect(41, 5, 1, 25, WOOD)
    p.rect(33, 8, 17, 16, PAPER)
    const strokes: [number, number, number, number, string][] = [
      [35, 19, 13, 3, GREEN], [35, 10, 6, 1, BLUE], [37, 14, 4, 5, PINK], [44, 10, 3, 3, YELLOW], [42, 16, 5, 3, VIOLET], [35, 11, 3, 1, BLUE], [38, 12, 2, 2, PINK],
    ]
    const n = Math.min(strokes.length, Math.floor(f / 2) + 1)
    for (const [x, y, w, h, c] of strokes.slice(0, n)) p.rect(x, y, w, h, c)
    const [x, y, , , c] = strokes[n - 1]!
    arm(29, 21)
    p.line(30, 20, x, y + (f % 2), LIGHT_WOOD)
    p.rect(x, y + (f % 2), 2, 1, c)
  },
}

const weights: Activity = {
  x: CENTRE,
  draw(p, f, arm) {
    const y = [24, 24, 23, 20, 15, 10, 7, 6, 6, 7, 6, 7, 10, 15, 20, 23][f]!
    arm(39, y + 1)
    arm(12, y + 1, true)
    p.rect(3, y + 1, 46, 1, STEEL)
    for (const x of [4, 45]) p.rect(x, y - 4, 3, 11, IRON)
    for (const x of [8, 42]) p.rect(x, y - 2, 2, 7, YELLOW)
  },
}

/** Three things thrown in an arc from one hand to the other. */
function toss(f: number, i: number): [number, number] {
  const t = ((f + i * (16 / 3)) % 16) / 16
  return t < 0.75 ? [5 + (t / 0.75) * 40, 20 - Math.sin((t / 0.75) * Math.PI) * 11] : [45 - ((t - 0.75) / 0.25) * 40, 25]
}

const servers: Activity = {
  x: CENTRE,
  draw(p, f, arm) {
    arm(43, 23 + (f % 4 > 1 ? 1 : 0))
    arm(8, 23 + (f % 4 > 1 ? 0 : 1), true)
    for (let i = 0; i < 3; i++) {
      const [cx, cy] = toss(f, i).map(Math.round) as [number, number]
      if (cy === 25 && cx > 13 && cx < 38) continue
      p.rect(cx - 4, cy - 2, 9, 5, IRON)
      p.rect(cx - 3, cy, 5, 1, STEEL)
      p.set(cx + 3, cy, (f + i) % 4 < 2 ? GREEN : YELLOW)
    }
  },
}

const chocolate: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    p.rect(30, 26, 21, 2, WOOD)
    p.rect(32, 28, 2, 6, WOOD)
    p.rect(47, 28, 2, 6, WOOD)
    p.rect(37, 24, 14, 2, DEEP_BLUE)
    p.rect(39, 24, 4, 1, WHITE)
    p.rect(45, 25, 4, 1, WHITE)
    p.rect(40, 13, 10, 9, DEEP_BLUE)
    p.rect(42, 15, 6, 1, WHITE); p.rect(42, 15, 1, 5, WHITE); p.rect(47, 15, 1, 5, WHITE); p.rect(42, 19, 6, 1, WHITE); p.rect(45, 17, 1, 3, WHITE)
    const sip = f >= 9 && f <= 13
    const [x, y] = sip ? [19, 20] : f === 8 || f === 14 ? [24, 19] : [30, 20]
    arm(x + 2, y + 3)
    p.rect(x, y, 6, 6, PINK)
    p.rect(x + 6, y + 1, 2, 1, PINK); p.rect(x + 7, y + 2, 1, 2, PINK); p.rect(x + 6, y + 4, 2, 1, PINK)
    p.rect(x, y, 6, 1, BROWN)
    p.rect(x + 1, y, 2, 1, WHITE)
    if (!sip) for (const i of [0, 1]) p.rect(x + 1 + i * 3 + (Math.floor(f / 2) % 2), y - 3 - ((f + i) % 3), 1, 2, STEEL)
  },
}

const fishing: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const bite = f >= 11
    p.rect(32, 30, 19, 4, DEEP_BLUE)
    p.rect(34, 29, 15, 1, BLUE)
    for (let i = 0; i < 3; i++) p.rect(34 + ((i * 6 + Math.floor(f / 2)) % 14), 31 + (i % 2), 3, 1, BLUE)
    const tipY = bite ? 10 : 6
    arm(29, 22)
    p.line(27, 23, 36, 14, WOOD)
    p.line(36, 14, 43, tipY, WOOD)
    const jump = bite ? [0, 5, 9, 9, 5][f - 11]! : 0
    const y = bite ? 28 - jump : 27 + (Math.floor(f / 3) % 2)
    p.line(43, tipY, 43, y, STEEL)
    if (bite && jump) {
      p.rect(41, y, 5, 3, TEAL)
      p.set(40, y + 1, TEAL); p.set(46, y, TEAL); p.set(46, y + 2, TEAL); p.set(42, y + 1, INK)
      p.set(38, 28, BLUE); p.set(48, 27, BLUE); p.set(37, 26, BLUE)
    } else {
      p.rect(42, y, 3, 1, '#FF3B5C')
      p.rect(42, y + 1, 3, 1, WHITE)
    }
  },
}

const laptop: Activity = {
  x: CENTRE,
  draw(p, f, arm) {
    const left = f % 4 < 2
    p.rect(14, 23, 24, 10, STEEL)
    p.rect(15, 24, 22, 8, IRON)
    p.rect(25, 27, 2, 2, WHITE)
    p.rect(11, 32, 30, 2, STEEL)
    arm(39, left ? 29 : 30)
    arm(12, left ? 30 : 29, true)
    const rise = Math.floor(f / 2)
    p.sprite(['.w.w', 'w.w.', '.w.w'], 42, 20 - rise, { w: GREEN })
    p.sprite(['w.w.', '.w.w', 'w.w.'], 6, 24 - ((rise + 4) % 8), { w: BLUE })
  },
}

const book: Activity = {
  x: CENTRE,
  draw(p, f, arm) {
    p.rect(12, 23, 28, 9, VIOLET)
    p.rect(13, 22, 12, 9, PAPER)
    p.rect(27, 22, 12, 9, PAPER)
    p.rect(25, 23, 2, 9, STEEL)
    for (const x of [15, 29]) for (let i = 0; i < 3; i++) p.rect(x, 24 + i * 2, i === 2 ? 5 : 8, 1, STEEL)
    const turn = f - 10
    if (turn >= 0) {
      const x = [37, 33, 29, 25, 20, 15][turn]!, lift = [0, 2, 4, 4, 2, 0][turn]!
      p.rect(Math.min(x, 26), 21 - lift, Math.abs(x - 26) + 1, 9, WHITE)
    }
    arm(40, 27)
    arm(11, 27, true)
  },
}

const magnifier: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const x = 40 + Math.round(wave(f) * 5)
    for (let i = 0; i < 4; i++) p.rect(32 + i * 5, i % 2 ? 31 : 29, 3, 2, IRON)
    for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
      const d = Math.hypot(i, j)
      if (d < 5.6) p.set(x + i, 23 + j, d > 4.3 ? YELLOW : '#CFE8FF')
    }
    p.rect(x - 1, 22, 3, 3, IRON)
    p.rect(x - 3, 20, 2, 1, WHITE)
    arm(30, 18)
    p.line(30, 18, x - 5, 20, WOOD, 2)
  },
}

const watering: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    p.rect(40, 29, 9, 5, VIOLET)
    p.rect(39, 28, 11, 2, VIOLET)
    const tall = 4 + Math.floor(f / 3)
    p.rect(44, 28 - tall, 1, tall, GREEN)
    p.rect(41, 26 - Math.floor(tall / 2), 3, 2, GREEN)
    p.rect(45, 25 - Math.floor(tall / 2), 3, 2, GREEN)
    if (f > 9) { p.rect(43, 25 - tall, 3, 3, PINK); p.set(44, 26 - tall, YELLOW) }
    arm(28, 18)
    p.rect(29, 13, 7, 6, BLUE)
    p.rect(30, 10, 5, 1, BLUE); p.rect(29, 11, 1, 2, BLUE); p.rect(35, 11, 1, 2, BLUE)
    p.line(36, 16, 39, 13, BLUE)
    p.rect(39, 12, 1, 3, STEEL)
    for (let i = 0; i < 4; i++) p.set(40 + i, 14 + ((f * 2 + i * 5) % 12), '#9AD0FF')
  },
}

const broom: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const x = 37 + Math.round(wave(f, 8) * 4)
    arm(29, 20)
    p.line(29, 14, x, 27, WOOD)
    p.rect(x - 2, 27, 6, 2, STEEL)
    for (let i = -3; i < 5; i++) p.rect(x + i, 29, 1, 5, i % 2 ? YELLOW : LIGHT_WOOD)
    if (f % 8 < 5) {
      const d = f % 8
      p.rect(44 + d, 31 - d, 2, 2, STEEL)
      p.rect(46 + d, 32 - Math.floor(d / 2), 1, 1, STEEL)
      p.rect(45 + d, 28 - d, 1, 1, STEEL)
    }
  },
}

const potion: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    p.rect(38, 12, 5, 9, '#CFE8FF')
    p.rect(37, 11, 7, 2, STEEL)
    for (let j = 0; j < 13; j++) {
      const half = Math.min(8, 3 + j)
      p.rect(40 - half, 20 + j, half * 2 + 1, 1, '#CFE8FF')
      if (j > 3) p.rect(41 - half, 20 + j, half * 2 - 1, 1, j === 4 ? '#A9F7C4' : GREEN)
    }
    p.rect(35, 27, 2, 4, '#A9F7C4')
    for (let i = 0; i < 4; i++) {
      const y = 30 - ((f + i * 4) % 16) * 2
      p.rect(38 + ((i * 3 + Math.floor(f / 3)) % 5), y, i % 2 ? 1 : 2, i % 2 ? 1 : 2, y > 23 ? WHITE : GREEN)
    }
    arm(30, 21)
    p.line(30, 20, 34, 16 + (f % 4 > 1 ? 1 : 0), STEEL)
    p.rect(33, 13 + (f % 4 > 1 ? 1 : 0), 3, 4, PINK)
  },
}

const juggling: Activity = {
  x: CENTRE,
  draw(p, f, arm) {
    arm(43, 23 + (f % 4 > 1 ? 1 : 0))
    arm(8, 23 + (f % 4 > 1 ? 0 : 1), true)
    for (let i = 0; i < 3; i++) {
      const [x, y] = toss(f, i).map(Math.round) as [number, number]
      if (y === 25 && x > 13 && x < 38) continue
      p.sprite(['.cc.', 'cwcc', 'cccc', '.cc.'], x - 1, y - 2, { c: [PINK, YELLOW, BLUE][i]!, w: WHITE })
    }
  },
}

const drum: Activity = {
  x: SIDE,
  draw(p, f, arm) {
    const beat = f % 4 < 2
    p.rect(32, 23, 17, 11, BLUE)
    p.rect(31, 21, 19, 3, WHITE)
    for (let i = 0; i < 4; i++) p.line(33 + i * 4, 24, 35 + i * 4, 31, YELLOW)
    p.rect(32, 32, 17, 2, WHITE)
    arm(28, 19)
    p.line(29, 18, 38, beat ? 20 : 13, LIGHT_WOOD)
    p.rect(38, beat ? 19 : 12, 2, 2, WOOD)
    p.line(30, 20, 44, beat ? 13 : 20, LIGHT_WOOD)
    p.rect(44, beat ? 12 : 19, 2, 2, WOOD)
    const rise = Math.floor(f / 2)
    p.sprite(['.cc', '.c.', 'cc.', 'cc.'], 42 + (rise % 2), 10 - rise, { c: PINK })
    p.sprite(['.cc', '.c.', 'cc.', 'cc.'], 33 - (rise % 2), 8 - ((rise + 4) % 8), { c: TEAL })
  },
}

export const ACTIVITIES = {
  hammer, clipboard, net, megaphone, torch, easel, weights, servers, chocolate, fishing,
  laptop, book, magnifier, watering, broom, potion, juggling, drum,
}
export type ActivityName = keyof typeof ACTIVITIES
