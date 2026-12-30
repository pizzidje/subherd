import type { Status } from '@subherd/engine/browser'
import { STATUS_WORD } from './card-text.js'

/** Each status has a symbol beside its word, so that colour is never the only sign. Drawn on a 12 x 12 grid. */
const SYMBOL: Record<Status, string> = {
  working: 'M3 1.5 L10.5 6 L3 10.5 Z',
  'long-step': 'M2 1 H10 V2.5 L7 6 L10 9.5 V11 H2 V9.5 L5 6 L2 2.5 Z',
  quiet: 'M7.5 1 A5 5 0 1 0 11 7.5 A4 4 0 0 1 7.5 1 Z',
  ended: 'M1.5 5 H10.5 V7 H1.5 Z',
  failed: 'M2.5 1 L6 4.5 L9.5 1 L11 2.5 L7.5 6 L11 9.5 L9.5 11 L6 7.5 L2.5 11 L1 9.5 L4.5 6 L1 2.5 Z',
  stopped: 'M2 2 H10 V10 H2 Z',
  finished: 'M1 6.5 L2.6 4.9 L4.8 7.1 L9.5 2 L11 3.5 L4.8 10.2 Z',
}

export const StatusMark = ({ status }: { status: Status }) => (
  <span className="status" data-status={status}>
    <svg viewBox="0 0 12 12" aria-hidden="true"><path d={SYMBOL[status]} /></svg>
    <span>{STATUS_WORD[status]}</span>
  </span>
)
