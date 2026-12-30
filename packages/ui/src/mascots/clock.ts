/** Frames in one loop of a mascot: 2 seconds. */
export const FRAMES = 16
/** Ticks per second. Every redraw of the window costs about the same, however little changes, so few redraws matter most. */
export const TICKS = 4
export const FRAMES_PER_TICK = FRAMES / 2 / TICKS

type Listener = (count: number) => void
const moving = new Set<Listener>()
const counting = new Set<Listener>()
let timer: ReturnType<typeof setInterval> | undefined
let count = 0
let lessMotion: MediaQueryList | undefined

function tick(): void {
  count++
  for (const listener of counting) listener(count)
  if (!lessMotion?.matches) for (const listener of moving) listener(count)
}

/** Runs the timer only while somebody can see something change. */
function update(): void {
  const run = document.visibilityState === 'visible' && (counting.size > 0 || (moving.size > 0 && !lessMotion?.matches))
  if (run && !timer) timer = setInterval(tick, 1_000 / TICKS)
  if (!run && timer) {
    clearInterval(timer)
    timer = undefined
  }
}

function add(listeners: Set<Listener>, listener: Listener): () => void {
  if (!moving.size && !counting.size) {
    lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    lessMotion.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
  }
  listeners.add(listener)
  update()
  return () => {
    listeners.delete(listener)
    update()
    if (moving.size || counting.size) return
    lessMotion?.removeEventListener('change', update)
    document.removeEventListener('visibilitychange', update)
  }
}

/** For movement. Everything shares one clock, so all changes land in the same redraw. The listener gets the number of ticks so far. */
export const onTick = (listener: Listener): (() => void) => add(moving, listener)
/** For numbers. Also runs when the system asks for less motion. */
export const onBeat = (listener: Listener): (() => void) => add(counting, listener)
/** False while nothing is due, so waiting for the next beat would take forever. */
export const isTicking = (): boolean => timer !== undefined
