import { ACTIVITIES } from './activities.js'
import { BODIES, BODY_WIDTH, type Body } from './bodies.js'
import { FRAMES } from './clock.js'
import { COLOURS, DARK, paletteOf, WHITE, type Look, type Pose } from './looks.js'
import { HEIGHT, Pixels, WIDTH } from './pixels.js'

const FRAMES_HALF = FRAMES / 2
const YELLOW = '#FFD84D'
const CENTRE = (WIDTH - BODY_WIDTH) / 2
type Eyes = 'open' | 'closed' | 'happy' | 'dizzy'

const EYES: Record<Eyes, string[]> = {
  open: ['wk', 'kk', 'kk'],
  closed: ['...', '...', 'kkk'],
  happy: ['.k.', 'k.k', '...'],
  dizzy: ['k.k', '.k.', 'k.k'],
}
const mirrored = (row: string) => [...row].reverse().join('')

/** Removes rows from the middle, so the creature sinks down a little. */
function squash(body: Body, by: number): string[] {
  const from = body.neck + 3
  return by ? [...body.half.slice(0, from), ...body.half.slice(from + by)] : body.half
}

function drawAccessory(p: Pixels, { accessory, body: name, colour }: Look, x: number, y: number): void {
  const body = BODIES[name]
  // Something red would vanish on a red creature, and gold on a yellow one.
  const [cloth, fold] = colour === 'red' || colour === 'pink' ? ['#3E8BFF', '#2460C4'] : ['#FF3B5C', '#B3203C']
  const frame = colour === 'yellow' || colour === 'lime' || colour === 'white' ? DARK : YELLOW
  const middle = x + BODY_WIDTH / 2
  const row = body.half.findIndex((r) => 'bdl'.includes(r[11]!) && 'bdl'.includes(r[8]!))
  const top = y + row
  const eyeY = y + body.eye[1], eyeX = x + body.eye[0], otherX = x + BODY_WIDTH - 2 - body.eye[0]
  switch (accessory) {
    case 'cap':
      p.rect(middle - 5, top - 3, 10, 2, cloth)
      p.rect(middle - 6, top - 1, 12, 2, cloth)
      p.rect(middle - 1, top - 4, 2, 1, WHITE)
      p.rect(middle + 5, top, 5, 1, fold)
      break
    case 'glasses':
      for (const left of [eyeX, otherX]) {
        p.rect(left - 1, eyeY - 2, 4, 1, frame); p.rect(left - 1, eyeY + 3, 4, 1, frame)
        p.rect(left - 2, eyeY - 1, 1, 4, frame); p.rect(left + 3, eyeY - 1, 1, 4, frame)
      }
      p.rect(eyeX + 4, eyeY, otherX - eyeX - 6, 1, frame)
      break
    case 'scarf':
      p.rect(middle - 8, y + body.neck - 1, 16, 2, cloth)
      p.rect(middle - 7, y + body.neck + 1, 14, 1, fold)
      p.rect(middle + 3, y + body.neck + 1, 3, 5, cloth)
      p.rect(middle + 3, y + body.neck + 4, 3, 1, WHITE)
      break
    case 'bow':
      p.sprite(['cc..cc', 'cccccc', 'ccwwcc', 'cc..cc'], middle - 3, y + body.neck - 1, { c: cloth, w: WHITE })
      break
    case 'headphones':
      p.rect(middle - 7, top - 1, 14, 1, '#D5DAE3')
      p.rect(middle - 9, top, 2, 2, '#D5DAE3'); p.rect(middle + 7, top, 2, 2, '#D5DAE3')
      p.rect(middle - 11, eyeY - 1, 3, 5, '#4A5162'); p.rect(middle + 8, eyeY - 1, 3, 5, '#4A5162')
      p.rect(middle - 11, top + 2, 1, eyeY - top - 3, '#D5DAE3'); p.rect(middle + 10, top + 2, 1, eyeY - top - 3, '#D5DAE3')
      break
    case 'flower':
      p.sprite(['.cc.', 'cyyc', 'cyyc', '.cc.'], middle + 2, top - 2, { c: '#FF8AC4', y: YELLOW })
      p.rect(middle + 1, top + 1, 1, 1, '#3CD070')
      break
    case 'none':
  }
}
/** One frame of a mascot, 0 to 15. Pure, so frames can be kept and compared. */
export function drawFrame(look: Look, pose: Pose, frame: number): Pixels {
  const p = new Pixels()
  const body = BODIES[look.body]
  const [base, , dark] = COLOURS[look.colour]
  const palette = paletteOf(look.colour)
  const activity = pose === 'working' ? ACTIVITIES[look.activity] : undefined

  const breathe = frame < FRAMES_HALF ? 0 : 1
  const low = pose === 'stopped' ? 3 : pose === 'failed' ? 2 : pose === 'quiet' ? 1 + breathe : pose === 'working' ? (frame % 8 < 4 ? 0 : 1) : 0
  const jump = pose === 'finished' ? [0, 2, 3, 2][Math.floor(frame / 2) % 4]! : 0
  const half = squash(body, low)
  const x = activity?.x ?? CENTRE
  const y = HEIGHT - half.length - jump

  if (body.tail) p.sprite(body.tail.rows, x + body.tail.x, y + body.tail.y + (frame % 8 < 4 ? 0 : 1), palette)
  p.sprite(half.map((row) => row + mirrored(row)), x, y, palette)

  const eyes: Eyes = pose === 'quiet' ? 'closed' : pose === 'failed' ? 'dizzy' : pose === 'finished' ? 'happy' : frame === 12 && pose === 'working' ? 'closed' : 'open'
  const rows = EYES[eyes]
  const wide = rows[0]!.length - 2
  const ink = body.brightEyes ? { k: WHITE, w: '#8E96A8' } : { k: DARK, w: WHITE }
  p.sprite(rows, x + body.eye[0] - wide, y + body.eye[1], ink)
  p.sprite(rows.map((r) => (eyes === 'open' ? r : mirrored(r))), x + BODY_WIDTH - 2 - body.eye[0], y + body.eye[1], ink)
  drawAccessory(p, look, x, y)

  const shoulder = y + body.neck + 3
  const arm = (toX: number, toY: number, left = false) => {
    p.line(left ? x + 3 : x + BODY_WIDTH - 5, shoulder, toX, toY, dark, 2)
    p.rect(toX - 1, toY - 1, 3, 3, base)
  }
  activity?.draw(p, frame, arm)

  if (pose === 'quiet') {
    const rise = Math.floor(frame / 2)
    p.sprite(['wwww', '..w.', '.w..', 'wwww'], 39, 12 - (rise % 4), { w: '#8E96A8' })
    p.sprite(['wwwww', '...w.', '..w..', '.w...', 'wwwww'], 45, 4 - (rise % 4), { w: '#C6CCD8' })
  }
  if (pose === 'failed') {
    for (let i = 0; i < 3; i++) {
      const a = ((frame + i * (16 / 3)) / 16) * Math.PI * 2
      p.sprite(['.y.', 'yyy', '.y.'], CENTRE + 10.5 + Math.cos(a) * 13, Math.max(1, y - 3) + Math.sin(a) * 2, { y: YELLOW })
    }
  }
  if (pose === 'finished') {
    arm(x + BODY_WIDTH + 1, shoulder - 7)
    arm(x - 2, shoulder - 7, true)
    const colours = ['#FF5FA2', YELLOW, '#3CD070', '#4AA3FF', '#FFFFFF']
    for (let i = 0; i < 14; i++) {
      // Two columns on either side, never in front of the creature.
      const cx = [2, 47, 8, 41, 5, 50, 11, 44, 0, 38, 7, 49, 3, 43][i]!, cy = (i * 13 + frame * 2) % 32
      p.rect(cx, cy, i % 2 ? 2 : 1, i % 2 ? 1 : 2, colours[i % 5]!)
    }
  }
  return p
}
