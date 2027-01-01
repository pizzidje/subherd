import type { AgentLessons, Board, Rating, RunDetails, RunSummary, Settings, SettingsPatch } from '@subherd/engine/browser'

/** `lost`: the app around the screens is gone, so nothing starts again by itself. Only for a home where that can happen. */
export type Connection = 'starting' | 'live' | 'restarting' | 'failed' | 'lost'

/** The only way the screens reach the outside. Each app that shows them provides one. */
export interface Bridge {
  /** The system, or `vscode` in an editor tab. */
  platform: string
  /** The version of the app around the screens. */
  version: string
  /** Whether the app around the screens shows notifications of the computer. */
  notifies?: boolean
  /** What to type to install the checklist add-on, and to remove it. */
  addonCommand: string
  removeCommand: string
  /** Where to type them: "a terminal", or the one that reads them right. */
  typeIn: string
  onBoard(listener: (board: Board) => void): () => void
  /** `problem` is why it `failed`, as a sentence, when trying again wouldn't help. */
  onConnection(listener: (connection: Connection, problem?: string) => void): () => void
  /** `find` names calls that must be included, however old they are. */
  getDetails(runId: string, find?: string[]): Promise<RunDetails | null>
  getHistory(): Promise<RunSummary[]>
  /** Calls the listener with the settings now, and after every change. */
  onSettings(listener: (settings: Settings) => void): () => void
  /** Fails when the change could not be saved. */
  changeSettings(patch: SettingsPatch): Promise<void>
  /** What an improvement agent wrote down, for people who use one. */
  getLessons(): Promise<AgentLessons[]>
  /** Null takes a rating back. Fails when it could not be saved. */
  rate(runId: string, rating: Rating | null): Promise<void>
  /** Hides a feedback item until its problem gets worse, or shows it again. */
  dismiss(itemId: string, dismissed: boolean): Promise<void>
  /** What to say when the connection is `lost`. */
  lost?: string
  /** Starts the engine again after it gave up. */
  retry(): void
  /** Calls the listener when something outside the screens asks for a run, such as a list beside them. */
  onOpenRun?(listener: (runId: string) => void): () => void
  /** Calls the listener when something outside the screens asks for the settings, such as the menu of the app. */
  onOpenSettings?(listener: () => void): () => void
  /** Calls the listener with why the add-on can't be installed now, or with nothing when it can, and after every change. Only for a home that has to prepare the add-on first. */
  onAddonProblem?(listener: (problem?: string) => void): () => void
}

declare global {
  interface Window { dashboard: Bridge }
}
