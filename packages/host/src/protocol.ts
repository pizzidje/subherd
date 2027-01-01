import type { Board, Settings, SettingsPatch } from '@subherd/engine/browser'
import type { Connection } from '../../ui/src/bridge.js'

const isId = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200

const MOST_IDS = 100
const isIds = (v: unknown) => Array.isArray(v) && v.length <= MOST_IDS && v.every(isId)
const isRating = (v: unknown) => v === 'up' || v === 'down' || v === null
const isYesOrNo = (v: unknown) => typeof v === 'boolean'

const CHANGEABLE = { tokenLimit: 1, agentTokenLimits: 1, hideBuiltIn: 1, mascots: 1, addonOfferClosed: 1, agentNotes: 1, limitAsked: 1, notify: 1, stopAtLimit: 1 } satisfies Partial<Record<keyof SettingsPatch, 1>>
const SWITCHES = ['agentNotes', 'limitAsked', 'notify', 'stopAtLimit']
const LONGEST_PATCH = 20_000

/** The store checks each value; this refuses unknown names and anything huge. It also checks the switches, because the store doesn't refuse a wrong value. */
function isPatch(v: unknown): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v) || !Object.keys(v).every((k) => Object.hasOwn(CHANGEABLE, k))) return false
  if (SWITCHES.some((k) => k in v && !isYesOrNo((v as Record<string, unknown>)[k]))) return false
  try { return JSON.stringify(v).length <= LONGEST_PATCH } catch { return false }
}

/** Every call the screens may make, with a check for each argument. */
const CALLS = { getDetails: [isId, isIds], getHistory: [], getLessons: [], changeSettings: [isPatch], rate: [isId, isRating], dismiss: [isId, isYesOrNo] } satisfies Record<string, ((v: unknown) => boolean)[]>

export type Method = keyof typeof CALLS
export interface Call { method: Method; args: unknown[] }

/** The page shows text from logs, so nothing it sends is trusted. Null means: refuse. */
export function readCall(method: unknown, args: unknown): Call | null {
  if (typeof method !== 'string' || !Object.hasOwn(CALLS, method) || !Array.isArray(args)) return null
  const checks: ((v: unknown) => boolean)[] = CALLS[method as Method]
  return args.length === checks.length && checks.every((check, i) => check(args[i])) ? { method: method as Method, args } : null
}

export type ToEngine = Call & { id: number }
export type FromEngine = { type: 'board'; board: Board } | { type: 'settings'; settings: Settings } | { type: 'refused'; problem: string } | { type: 'reply'; id: number; value?: unknown; failed?: true }
/** `problem` is why the engine refused to start, as a sentence. The connection has `failed` then. */
export interface Shown { connection: Connection; problem?: string; board?: Board; settings?: Settings }

/** What to type to install the add-on, and to remove it. `typeIn` is where, as words for a sentence: on Windows not every terminal reads the commands the same way. */
export interface AddonCommands { addonCommand: string; removeCommand: string; typeIn: string }
const COMMANDS = '--addon-commands='
/** How a window learns the commands: as one argument, written so that no system changes its quotes or lines on the way. */
export const toArgument = (commands: AddonCommands): string => COMMANDS + encodeURIComponent(JSON.stringify(commands))
export function fromArguments(args: string[]): AddonCommands {
  const found = args.find((a) => a.startsWith(COMMANDS))
  return found === undefined ? { addonCommand: '', removeCommand: '', typeIn: 'a terminal' } : JSON.parse(decodeURIComponent(found.slice(COMMANDS.length))) as AddonCommands
}
