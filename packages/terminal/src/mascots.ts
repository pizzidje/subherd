import { BODIES } from '../../ui/src/mascots/bodies.js'
import { DARK, paletteOf, WHITE, type Look, type Pose } from '../../ui/src/mascots/looks.js'
import type { Grid } from './grid.js'

export const SIZE = 12
/** 12 rows of 12 colours. */
export type Small = (string | undefined)[][]

/** Of 4 pixels the most frequent wins, but what makes a face counts for more. */
const WEIGHT: Record<string, number> = { n: 2.1, p: 1.4, k: 1.3, t: 1.2, '.': 1.1 }
/** Pixels of the left eye, from its top. There is no room for more than a hint. */
const EYES: Record<Pose, [x: number, y: number][]> = {
  working: [[0, 0], [0, 1]], stopped: [[0, 0], [0, 1]], quiet: [[0, 1]], finished: [[0, 0]], failed: [[0, 0], [-1, 1]],
}

function strongest(letters: string[]): string {
  const weights = new Map<string, number>()
  for (const letter of letters) weights.set(letter, (weights.get(letter) ?? 0) + (WEIGHT[letter] ?? 1))
  return [...weights].reduce((best, next) => (next[1] > best[1] ? next : best))[0]
}

/** The creatures of the desktop app at half their size, without what they wear or hold. */
export function smallMascot(look: Look, pose: Pose, frame: 0 | 1): Small {
  const body = BODIES[look.body]
  const palette = paletteOf(look.colour)
  // The rabbit is higher than the others, so its ears lose their tips.
  const above = body.half.length - 2 * SIZE
  const letter = (x: number, y: number) => body.half[above + y]?.[x] ?? '.'
  const picture: Small = Array.from({ length: SIZE }, (_, y) => {
    const left = Array.from({ length: SIZE / 2 }, (_, x) => palette[strongest([letter(2 * x, 2 * y), letter(2 * x + 1, 2 * y), letter(2 * x, 2 * y + 1), letter(2 * x + 1, 2 * y + 1)])])
    return [...left, ...[...left].reverse()]
  })

  const eyeX = Math.round(body.eye[0] / 2), eyeY = Math.floor((body.eye[1] - above) / 2)
  for (const [x, y] of EYES[pose]) for (const at of [eyeX + x, SIZE - 1 - eyeX - x]) picture[eyeY + y]![at] = body.brightEyes ? WHITE : DARK

  // It sinks by losing a row below its neck, so its feet stay on the ground.
  if (pose === 'stopped' || frame === 1) {
    picture.splice(Math.floor((body.neck - above) / 2) + 1, 1)
    picture.unshift(new Array(SIZE).fill(undefined))
  }
  return picture
}

/** Takes 12 columns and 6 rows. */
export function drawMascot(g: Grid, x: number, y: number, look: Look, pose: Pose, frame: 0 | 1): void {
  smallMascot(look, pose, frame).forEach((row, j) => row.forEach((colour, i) => { if (colour) g.pixel(x + i, 2 * y + j, colour) }))
}
