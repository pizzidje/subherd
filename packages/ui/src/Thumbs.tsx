import type { Rating } from '@subherd/engine/browser'

const THUMB = 'M3.5 10.5H7V20H3.5zM7 10.5l3.800-7.300c1.700 0 2.600 1.200 2.300 2.700l-.7 3.600h6c1.300 0 2.200 1.200 1.900 2.400l-1.700 6.500c-.3 1-1.100 1.600-2.100 1.600H7z'
const WORDS = { up: 'Good', down: 'Poor' } as const

/** The user's own verdict on a run. Pressing the chosen thumb again takes it back. */
export function Thumbs({ name, rating, onRate }: { name: string; rating: Rating | null; onRate(rating: Rating | null): void }) {
  return (
    <span className="thumbs">
      {(['up', 'down'] as const).map((r) => (
        <button key={r} type="button" className="thumb" data-rating={r} aria-label={`${WORDS[r]} work by ${name}`} title={`${WORDS[r]} work`} aria-pressed={rating === r} onClick={() => onRate(rating === r ? null : r)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={THUMB} /></svg>
        </button>
      ))}
    </span>
  )
}
