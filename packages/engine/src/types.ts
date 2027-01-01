export interface TokenCounts { input: number; output: number; cacheRead: number; cacheWrite5m: number; cacheWrite1h: number }

export interface ToolUse { id: string; name: string; input: Record<string, unknown> }

/** `at` is milliseconds since 1970. */
interface RowBase { at: number; cwd?: string }

export type LogRow =
  /** `automatic` marks messages Claude Code writes itself, which continue the current work. */
  | (RowBase & { kind: 'prompt'; text: string; automatic: boolean })
  | (RowBase & { kind: 'tool-results'; results: { id: string; isError: boolean }[] })
  /** The user stopped it, on its own or with the whole chat, or the plugin did at the user's limit. */
  | (RowBase & { kind: 'interrupted'; atLimit?: true })
  /** The note that the plugin's hook gave the agent after a failed call. */
  | (RowBase & { kind: 'note'; callId?: string })
  | (RowBase & {
      kind: 'response'; messageId: string; model: string; speed: string; usage: TokenCounts; usageKnown: boolean
      texts: string[]; toolUses: ToolUse[]; stopReason: string | null; apiError: boolean
    })

/** `current` is the step being worked on, counted from 1; 0 means none has begun. */
export interface Checklist { steps: string[]; current: number; revised: boolean }

/** With its name, because a new plan can put a step that stays in another place. */
export interface Step { number: number; name: string }

export interface Lines { added: number; removed: number }

export interface ToolCall {
  id: string; name: string; inputHash: string
  /** The file for file tools, or only the program name for commands, since arguments can hold secrets. */
  target?: string
  /** What the call is for: the agent's own description, search words or a site name. For the screen only, never saved. */
  about?: string
  startedAt: number; endedAt?: number; isError?: boolean
  step?: Step
  /** How much an edit changes. For the screen only, never saved. */
  lines?: Lines
}

export interface ResponseUse {
  messageId: string; at: number; model: string; speed: string; usage: TokenCounts
  /** The token counts had a shape this version doesn't know, so the zeros mean nothing. */
  unknownUsage?: true
}

/** One piece of work: the first task, or a follow-up sent after the agent handed back. */
export interface Round {
  index: number; startedAt: number; lastActivityAt: number; closedAt?: number
  /** When it was stopped, until it goes on. */
  interruptedAt?: number
  /** The plugin stopped it at the user's limit, until it goes on. */
  stoppedAtLimit?: true
  checklist?: Checklist
  /** The step that the agent is on. */
  step?: Step
  toolCalls: ToolCall[]; responses: ResponseUse[]
  endedOnApiError: boolean; result?: string
  /** What the agent was asked, and its newest messages. For the screen only, never saved. */
  request?: string; said: { at: number; text: string; step?: Step }[]; saidBefore?: number
  note?: { at: number; callId?: string; step?: Step }
  /** What the agent says would have prevented its trouble. It counts only after a note. */
  lesson?: string
}
