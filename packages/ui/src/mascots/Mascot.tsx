import { useEffect, useRef } from 'react'
import { FRAMES, FRAMES_PER_TICK, onTick } from './clock.js'
import { drawFrame } from './draw.js'
import { hash, type Look, type Pose } from './looks.js'
import { HEIGHT, WIDTH } from './pixels.js'

export { drawFrame }

/** The frames that are shown, side by side in one picture. */
const LENGTH = FRAMES / FRAMES_PER_TICK
/** A frame that looks right on its own. */
const STILL = 1
const MOST_STRIPS = 300
const strips = new Map<string, string>()

/** Each strip is drawn once, however many agents share it. */
function stripOf(look: Look, pose: Pose): string {
  const key = `${look.body} ${look.colour} ${look.accessory} ${look.activity} ${pose}`
  let strip = strips.get(key)
  if (strip === undefined) {
    const canvas = document.createElement('canvas')
    canvas.width = WIDTH * LENGTH
    canvas.height = HEIGHT
    const context = canvas.getContext('2d')
    for (let i = 0; context && i < LENGTH; i++) {
      drawFrame(look, pose, i * FRAMES_PER_TICK).forEach((x, y, colour) => { context.fillStyle = colour; context.fillRect(i * WIDTH + x, y, 1, 1) })
    }
    strip = context ? `url(${canvas.toDataURL()})` : ''
    if (strips.size >= MOST_STRIPS) strips.clear()
    strips.set(key, strip)
  }
  return strip
}

/**
 * Decoration only: the card says the same in words. `scale` is the size of one pixel.
 * Shifting a strip costs less than redrawing a canvas for every mascot (see scripts/measure-app.mjs).
 */
export function Mascot({ look, pose, scale = 2, still = false }: { look: Look; pose: Pose; scale?: number; still?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const { body, colour, accessory, activity } = look
  const width = WIDTH * scale
  useEffect(() => {
    const { style } = ref.current!
    const show = (frame: number) => { style.transform = `translateX(${-frame * width}px)` }
    style.backgroundImage = stripOf({ body, colour, accessory, activity }, pose)
    show(STILL)
    const ahead = hash(`${body} ${colour}`) % LENGTH // out of step, or all would blink at once
    return still || pose === 'stopped' ? undefined : onTick((count) => show((count + ahead) % LENGTH))
  }, [body, colour, accessory, activity, pose, still, width])
  return <span className="mascot" style={{ width, height: HEIGHT * scale }} aria-hidden="true"><span ref={ref} style={{ width: width * LENGTH }} /></span>
}
