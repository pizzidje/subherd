import type { Status } from './status.js'

export interface RoundSummary { agentType: string; endedAt: number; status: Status; toolCalls: number; durationMs: number; tokens: number; checklist?: true }
export interface Spread { median: number; p90: number }
export interface Usual { rounds: number; toolCalls: Spread; durationMs: Spread; tokens: Spread }

const MIN_ROUNDS = 5

function spread(values: number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b)
  const nearestRank = (p: number) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] ?? 0
  return { median: nearestRank(0.5), p90: nearestRank(0.9) }
}

/** What a finished round of this agent type normally takes, or null when there's too little history. */
export function usualUse(past: RoundSummary[], agentType: string): Usual | null {
  const own = past.filter((r) => r.agentType === agentType && r.status === 'finished')
  if (own.length < MIN_ROUNDS) return null
  return {
    rounds: own.length,
    toolCalls: spread(own.map((r) => r.toolCalls)),
    durationMs: spread(own.map((r) => r.durationMs)),
    tokens: spread(own.map((r) => r.tokens)),
  }
}
