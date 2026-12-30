import type { EngineState, RunState, SessionState } from '../src/engine.js'
import type { Round, ToolCall } from '../src/types.js'
import { noTokens } from './helpers.js'

export const call = (id: string, name: string, o: Partial<ToolCall> = {}): ToolCall => ({ id, name, inputHash: id, startedAt: 0, ...o })
export const round = (o: Partial<Round> = {}): Round => ({ index: 0, startedAt: 0, lastActivityAt: 0, toolCalls: [], responses: [], said: [], endedOnApiError: false, ...o })
export const runState = (id: string, o: Partial<RunState> = {}): RunState => {
  const r = o.round ?? round()
  return {
    id, sessionId: 's1', status: 'working', progress: null, round: r, roundCount: 1, openCall: r.toolCalls.find((c) => c.endedAt === undefined),
    tokens: noTokens, roundTokens: noTokens, usual: null, ...o,
    meta: { agentType: 'qa', isBuiltIn: false, description: 'Test things', finished: false, stoppedByUser: false, updatedAt: 0, ...o.meta },
  }
}
export const session = (id: string, lastActivityAt: number, runs: RunState[]): SessionState =>
  ({ id, lastActivityAt, ownTokens: noTokens, totalTokens: noTokens, runs })
export const state = (sessions: SessionState[], path = '/work/my-app'): EngineState =>
  ({ projects: [{ path, name: 'my-app', sessions }], problems: [], checklistSeen: false, today: { tokens: noTokens } })
