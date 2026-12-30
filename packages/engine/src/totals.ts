import { addTokens, NO_TOKENS } from './tokens.js'
import type { ResponseUse, TokenCounts } from './types.js'

/** Tokens added up one response at a time, so a long session isn't recounted on every change. */
export class RunningTotal {
  tokens: TokenCounts = NO_TOKENS
  /** Some response said its tokens in a shape that can't be read, so the sum is short. */
  unknownUsage = false

  add(use: ResponseUse): void {
    this.unknownUsage ||= use.unknownUsage === true
    this.tokens = addTokens(this.tokens, use.usage)
  }
}
