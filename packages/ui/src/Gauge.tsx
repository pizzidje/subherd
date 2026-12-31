import type { Status } from '@subherd/engine/browser'

const TICKS = 25
const LINES = Array.from({ length: TICKS }, (_, i) => {
  const angle = Math.PI * (1 - i / (TICKS - 1))
  const at = (r: number) => [100 + r * Math.cos(angle), 98 - r * Math.sin(angle)].map((v) => Number(v.toFixed(2))) as [number, number]
  return [...at(85), ...at(97)] as const
})

/** 0% lights nothing and only 100% lights everything. */
function litTicks(progress: number): number {
  if (progress >= 100) return TICKS
  return progress <= 0 ? 0 : Math.min(TICKS - 1, Math.max(1, Math.round((progress / 100) * TICKS)))
}

/** A half circle of ticks, lit from the left as far as the percentage goes. Without a percentage it stays empty and has no `text`. Nothing in it moves by itself: a tick only fades in when the number has risen. */
export function Gauge({ progress, text, status, still = false }: { progress: number | null; text: string; status: Status; still?: boolean }) {
  const lit = litTicks(progress ?? 0)
  return (
    <div className="gauge" data-status={status} data-still={still} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress ?? undefined} aria-valuetext={text || 'No percentage'}>
      <svg viewBox="0 0 200 102" aria-hidden="true">
        {LINES.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} data-lit={i < lit} />)}
      </svg>
      {text && <span className="percent" data-words={!text.endsWith('%')}>{text}</span>}
    </div>
  )
}
