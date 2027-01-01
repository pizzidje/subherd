import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { addonScopes, addonStamp, pluginsDirOf } from './addon-state.js'
import { readCustomAgents } from './agents.js'
import { endsInView, toBoard, type Board } from './board.js'
import { claudeFolders, whyRefused } from './data-folder.js'
import type { RunDetails } from './details.js'
import { defaultClaudeDir } from './discover.js'
import { createEngine, type Engine, type EngineState, type RunState } from './engine.js'
import { feedbackFor, type CustomAgent, type Score } from './feedback.js'
import { readLessons, type AgentLessons } from './lessons.js'
import { RatingStore, type Rated, type Rating } from './ratings.js'
import { Retries } from './retries.js'
import { DEFAULT_SETTINGS, withoutNotes, type Settings, type SettingsPatch } from './settings-shape.js'
import { SettingsStore } from './settings.js'
import { isOver } from './status.js'
import { defaultDataDir, type RunSummary } from './summaries.js'
import { shorten } from './words.js'

/** Agent files and lessons change rarely. */
const READ_SOURCES_EVERY = 60_000
/** Other copies change settings and ratings. */
const FOLLOW_EVERY = 1_000
/** How long an agent that has just finished shows that, before it goes to the finished ones. */
const FINISHING_FOR = 2_000

const runsOf = (state: EngineState): RunState[] => state.projects.flatMap((p) => p.sessions.flatMap((s) => s.runs))

/** The engine together with everything the user chose: what any version of the app needs behind its screens. */
export class Dashboard {
  private readonly engine: Engine
  private readonly claudeDir: string
  private readonly pluginsDir: string
  private readonly settingsStore: SettingsStore
  private readonly ratingStore: RatingStore
  private readonly now: () => number
  private readonly dataDir: string
  private settings = DEFAULT_SETTINGS
  private ratings = new Map<string, Rated>()
  /** A time, so that it is also another one after the engine has started again. */
  private detailsAt = Date.now()
  private lessons: { scores: Score[]; lessons: AgentLessons[] } = { scores: [], lessons: [] }
  private customAgents: CustomAgent[] = []
  private scores: Score[] = []
  private boardListener: (board: Board) => void = () => {}
  private settingsListener: (settings: Settings) => void = () => {}
  /** Whether the add-on is installed. Nothing as long as nobody could tell. */
  private hasAddon?: boolean
  /** While the record gives no answer, it is looked at again without waiting for a change. */
  private readonly addonRetries: Retries
  private stopped = false
  private queue: Promise<unknown> = Promise.resolve()
  /** What settings, ratings and the record of the add-on looked like just before they were last read. */
  private seen: string[] = []
  private timer?: NodeJS.Timeout
  private followTimer?: NodeJS.Timeout
  /** The runs that were not over when the board was last sent. */
  private atWork = new Set<string>()
  private readonly finishing = new Map<string, NodeJS.Timeout>()

  constructor({ claudeDir: given, dataDir = defaultDataDir(), now = Date.now }: { claudeDir?: string; dataDir?: string; now?: () => number } = {}) {
    const claudeDir = given ?? defaultClaudeDir()
    this.engine = createEngine({ claudeDir, dataDir, now })
    this.claudeDir = claudeDir
    // The variable for the plugins belongs to the usual folder, not to one that somebody named here.
    this.pluginsDir = given === undefined ? pluginsDirOf(claudeDir) : join(claudeDir, 'plugins')
    this.settingsStore = new SettingsStore(dataDir, now)
    this.ratingStore = new RatingStore(dataDir, now)
    this.now = now
    this.dataDir = dataDir
    this.addonRetries = new Retries(now)
  }

  onBoard(listener: (board: Board) => void): void { this.boardListener = listener }
  onSettings(listener: (settings: Settings) => void): void { this.settingsListener = listener }

  /** Fails before it reads or writes anything when the data folder can't be used. The error is a sentence for the user. */
  async start(): Promise<void> {
    const why = whyRefused(this.dataDir, [this.claudeDir, ...claudeFolders()])
    if (why !== undefined) throw new Error(why)
    await this.inTurn(async () => {
      this.seen = await this.stamps();
      [this.settings, this.ratings] = await Promise.all([this.settingsStore.load(), this.ratingStore.load(), this.loadAddon()])
    })
    if (this.stopped) return
    this.settingsListener(this.settings)
    this.engine.onChange((state) => this.send(state))
    await this.engine.start()
    await this.readSources()
    if (this.stopped) return
    this.send()
    this.followSoon()
    this.timer = setInterval(() => { void this.readSources().then(() => this.send()) }, READ_SOURCES_EVERY)
    // Advice looks at past runs, so make sure they are all known. This can take a while the first time.
    void this.engine.loadHistory().then(() => this.send(), () => {})
  }

  async stop(): Promise<void> {
    this.stopped = true
    clearInterval(this.timer)
    clearTimeout(this.followTimer)
    for (const timer of this.finishing.values()) clearTimeout(timer)
    this.boardListener = this.settingsListener = () => {}
    await Promise.all([this.engine.stop(), this.queue])
  }

  async getDetails(runId: string, find: string[]): Promise<RunDetails | null> {
    const run = await this.engine.getDetails(runId, find)
    const rating = this.ratings.get(runId)?.rating
    return run && { ...run, ...(rating ? { rating } : {}) }
  }

  getHistory(): Promise<RunSummary[]> { return this.engine.loadHistory() }
  /** Lessons only have the name of an agent. One the user wrote counts as that, also when a built-in one has the same name. */
  async getLessons(): Promise<AgentLessons[]> {
    if (!this.settings.hideBuiltIn) return this.lessons.lessons
    const runs = [...this.liveRuns().map((r) => r.meta), ...this.engine.getSummaries()]
    const own = new Set([...this.customAgents.map((a) => a.name), ...runs.filter((r) => r.isBuiltIn === false).map((r) => r.agentType)].map(shorten))
    const builtIn = new Set(runs.filter((r) => r.isBuiltIn).map((r) => shorten(r.agentType)))
    return this.lessons.lessons.filter(({ agentType }) => own.has(agentType) || !builtIn.has(agentType))
  }

  changeSettings(patch: SettingsPatch): Promise<void> {
    return this.inTurn(async () => {
      this.settings = await this.settingsStore.change(patch)
      this.settingsListener(this.settings)
      this.send()
    })
  }

  /** Hides an item until its problem gets worse, or shows it again. */
  dismiss(itemId: string, dismissed: boolean): Promise<void> { return this.changeSettings({ dismissed: { [itemId]: dismissed || null } }) }

  async rate(runId: string, rating: Rating | null): Promise<void> {
    const agentType = this.agentTypeOf(runId)
    if (agentType === undefined) throw new Error('Unknown run')
    await this.inTurn(async () => {
      await this.ratingStore.rate(runId, agentType, rating)
      if (rating) this.ratings.set(runId, { agentType, rating })
      else this.ratings.delete(runId)
      this.ratingsChanged()
      this.send()
    })
  }

  /** Changes and reads go one at a time, so something read earlier never replaces something newer. */
  private inTurn<T>(task: () => Promise<T>): Promise<T> {
    const turn = this.queue.then(task)
    this.queue = turn.catch(() => {})
    return turn
  }

  private stamps(): Promise<string[]> { return Promise.all([this.settingsStore.stamp(), this.ratingStore.stamp(), addonStamp(this.pluginsDir).then((stamp) => this.addonRetries.stamp(stamp))]) }

  /** The next look starts a second after the last one ended, so slow ones never pile up. */
  private followSoon(): void {
    if (!this.stopped) this.followTimer = setTimeout(() => { void this.inTurn(() => this.follow()).catch(() => {}).then(() => this.followSoon()) }, FOLLOW_EVERY)
  }

  /** Reads again what another copy has changed. This copy's own changes are noticed too, but are no news. */
  private async follow(): Promise<void> {
    if (this.stopped) return
    const before = this.seen
    this.seen = await this.stamps()
    const [settings, ratings, addon] = this.seen.map((stamp, i) => stamp !== before[i])
    const news = [settings && await this.reloadSettings(), ratings && await this.reloadRatings(), addon && await this.loadAddon(true)]
    if (news.includes(true)) this.send()
  }

  /** While the file can't be read, everything stays as it was, but there are no notes. */
  private async reloadSettings(): Promise<boolean> {
    const settings = await this.settingsStore.reload() ?? withoutNotes(this.settings)
    if (isDeepStrictEqual(settings, this.settings)) return false
    this.settings = settings
    this.settingsListener(settings)
    return true
  }

  /** True when it was installed or removed since. While nobody can tell, it stays as it was. `once` is for the repeated looks: what the user does waits for them. */
  private async loadAddon(once = false): Promise<boolean> {
    const before = this.hasAddon, scopes = await addonScopes(this.pluginsDir, once)
    if (scopes) { this.addonRetries.worked(); this.hasAddon = scopes.length > 0 } else this.addonRetries.failed()
    return this.hasAddon !== before
  }

  private async reloadRatings(): Promise<boolean> {
    const ratings = await this.ratingStore.load()
    if (isDeepStrictEqual(ratings, this.ratings)) return false
    this.ratings = ratings
    this.ratingsChanged()
    return true
  }

  private ratingsChanged(): void {
    this.detailsAt = Math.max(Date.now(), this.detailsAt + 1)
    this.updateScores()
  }

  private liveRuns(): RunState[] { return runsOf(this.engine.getState()) }

  private agentTypeOf(runId: string): string | undefined {
    return (this.liveRuns().find((r) => r.id === runId)?.meta ?? this.engine.getSummaries().find((s) => s.id === runId))?.agentType
  }

  private readSources(): Promise<void> {
    return this.inTurn(async () => {
      if (this.stopped) return
      const projects = this.engine.getState().projects.map((p) => p.path)
      ;[this.customAgents, this.lessons] = await Promise.all([readCustomAgents(this.claudeDir, projects), readLessons(this.claudeDir)])
      this.updateScores()
    })
  }

  private updateScores(): void {
    this.scores = [
      ...[...this.ratings.values()].map(({ agentType, rating }): Score => ({ agentType, value: rating === 'up' ? 5 : 1, from: 'rating' })),
      ...this.lessons.scores,
    ]
  }

  /** Only a run that this app has seen at work, so that nothing of this shows at the start. */
  private noteFinished(runs: RunState[]): void {
    for (const run of runs) {
      const { id } = run
      if (!endsInView(run) || !this.atWork.has(id)) continue
      clearTimeout(this.finishing.get(id))
      this.finishing.set(id, setTimeout(() => { this.finishing.delete(id); this.send() }, FINISHING_FOR))
    }
    this.atWork = new Set(runs.filter((r) => !isOver(r.status)).map((r) => r.id))
  }

  private send(state: EngineState = this.engine.getState()): void {
    if (this.stopped) return
    this.noteFinished(runsOf(state))
    const { settings, ratings, detailsAt, scores, customAgents, hasAddon = true } = this
    const now = this.now()
    this.boardListener(toBoard(state, now, { settings, ratings, detailsAt, hasAddon, finishing: this.finishing, feedback: feedbackFor({ state, history: this.engine.getSummaries(), scores, customAgents, settings, now }) }))
  }
}
