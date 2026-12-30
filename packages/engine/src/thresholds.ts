const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** When something is worth mentioning. Every number behind the feedback is here. */
export const FAILED_TIMES = 3
export const REPEATED_TIMES = 4
export const REREAD_TIMES = 5
export const STUCK_AFTER = 10 * MINUTE
export const TIMES_USUAL_USE = 3
/** Runs of one agent with the same problem. */
export const SAME_PROBLEM_RUNS = 3
export const LOW_SCORE = 2.5
export const MIN_SCORES = 3
export const FOLLOW_UP_RUNS = 5
export const FOLLOW_UP_SHARE = 0.5
/** An agent with at most this many runs in the period is rarely used. */
export const RARE_RUNS = 1
export const PERIOD = 30 * DAY
