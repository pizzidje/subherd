/** What a user chose for an agent's mascot. The screens check each part, so an old name does no harm. */
export interface MascotChoice { body?: string; colour?: string; accessory?: string; activity?: string }
export interface Settings {
  /** Most tokens for one run before the app warns. Null means no warning. */
  tokenLimit: number | null
  agentTokenLimits: Record<string, number>
  hideBuiltIn: boolean
  mascots: Record<string, MascotChoice>
  dismissed: string[]
  addonOfferClosed: boolean
  /** Whether the plugin gives notes to agents in trouble, which uses the user's own tokens. */
  agentNotes: boolean
  /** Whether the question about the limit was answered, also with "no limit". */
  limitAsked: boolean
  /** Whether the computer shows a notification when an agent uses too much. */
  notify: boolean
  /** Whether the plugin stops an agent that passes its limit. Without the user's own yes a limit only warns. */
  stopAtLimit: boolean
}

export const DEFAULT_SETTINGS: Settings = { tokenLimit: null, agentTokenLimits: {}, hideBuiltIn: false, mascots: {}, dismissed: [], addonOfferClosed: false, agentNotes: true, limitAsked: false, notify: true, stopAtLimit: false }

/** What to change. Entries for agents are changed one by one, null removes one, and so are dismissed items. */
export type SettingsPatch = Partial<Omit<Settings, 'agentTokenLimits' | 'mascots' | 'dismissed'>> & {
  agentTokenLimits?: Record<string, number | null>
  mascots?: Record<string, MascotChoice | null>
  dismissed?: Record<string, true | null>
}

const MOST_DISMISSED = 1_000

type Obj = Record<string, unknown>
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isLimit = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean'

function mascotOf(v: unknown): MascotChoice | null {
  if (!isObj(v)) return null
  const parts = (['body', 'colour', 'accessory', 'activity'] as const).flatMap((k) => (typeof v[k] === 'string' ? [[k, v[k]]] : []))
  return parts.length ? Object.fromEntries(parts) as MascotChoice : null
}

/** For a file that can't be read: it may say that the plugin gives no notes and stops nobody, and neither may come back by itself. */
export const withoutNotes = (s: Settings): Settings => ({ ...s, agentNotes: false, stopAtLimit: false })

/** Reads each field by itself, so one wrong value resets only that field. A wrong value for notes switches them off. */
export function readSettings(raw: Obj): Settings {
  const d = DEFAULT_SETTINGS
  return {
    tokenLimit: isLimit(raw.tokenLimit) ? raw.tokenLimit : d.tokenLimit,
    agentTokenLimits: isObj(raw.agentTokenLimits) ? Object.fromEntries(Object.entries(raw.agentTokenLimits).filter((e): e is [string, number] => isLimit(e[1]))) : {},
    hideBuiltIn: isBoolean(raw.hideBuiltIn) ? raw.hideBuiltIn : d.hideBuiltIn,
    mascots: isObj(raw.mascots) ? Object.fromEntries(Object.entries(raw.mascots).flatMap(([name, v]) => { const m = mascotOf(v); return m ? [[name, m]] : [] })) : {},
    dismissed: Array.isArray(raw.dismissed) ? raw.dismissed.filter((s): s is string => typeof s === 'string').slice(-MOST_DISMISSED) : [],
    addonOfferClosed: isBoolean(raw.addonOfferClosed) ? raw.addonOfferClosed : d.addonOfferClosed,
    agentNotes: raw.agentNotes === undefined ? d.agentNotes : raw.agentNotes === true,
    limitAsked: isBoolean(raw.limitAsked) ? raw.limitAsked : d.limitAsked,
    notify: isBoolean(raw.notify) ? raw.notify : d.notify,
    stopAtLimit: raw.stopAtLimit === true,
  }
}

const merged = (old: Obj, change: Obj = {}): Obj => Object.fromEntries(Object.entries({ ...old, ...change }).filter(([, v]) => v !== null))

export function applyPatch(old: Settings, patch: SettingsPatch): Settings {
  const { dismissed = {} } = patch
  return readSettings({
    ...old, ...patch,
    agentTokenLimits: merged(old.agentTokenLimits, patch.agentTokenLimits), mascots: merged(old.mascots, patch.mascots),
    dismissed: [...old.dismissed.filter((id) => !Object.hasOwn(dismissed, id)), ...Object.keys(dismissed).filter((id) => dismissed[id])],
  })
}

/** Whether the user hides this agent, or a run of it. */
export const isHidden = ({ hideBuiltIn }: Pick<Settings, 'hideBuiltIn'>, { isBuiltIn }: { isBuiltIn?: boolean }): boolean => hideBuiltIn && isBuiltIn === true

/** The most tokens a run of this agent may use before the app warns, or null. */
export const limitOf = (s: Pick<Settings, 'tokenLimit' | 'agentTokenLimits'>, agentType: string): number | null =>
  Object.hasOwn(s.agentTokenLimits, agentType) ? s.agentTokenLimits[agentType]! : s.tokenLimit
