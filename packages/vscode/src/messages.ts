import type { Shown } from '@subherd/host/protocol'

export type FromPage = { type: 'ready' } | { type: 'retry' } | { type: 'call'; id: number; method: unknown; args: unknown }
export type ToPage = { type: 'shown'; shown: Shown } | { type: 'reply'; id: number; value?: unknown; failed?: true } | { type: 'open-run'; runId: string } | { type: 'alive' }
  /** Why the add-on can't be installed now. Without a problem, it can be again. */
  | { type: 'addon'; problem?: string }

/** How often the extension tells a page that it is still there, in milliseconds. */
export const SIGN_EVERY = 2_000

/** The page shows text from logs, so nothing it sends is trusted. Null means: refuse. `readCall` checks the call itself. */
export function readPage(value: unknown): FromPage | null {
  if (typeof value !== 'object' || value === null) return null
  const { type, id, method, args } = value as Record<string, unknown>
  if (type === 'ready' || type === 'retry') return { type }
  return type === 'call' && Number.isSafeInteger(id) ? { type, id: id as number, method, args } : null
}
