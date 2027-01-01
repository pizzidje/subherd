import { applyPatch, byName, DEFAULT_SETTINGS, type AgentLessons, type Board, type Card, type FeedbackItem, type Rating, type RoundDetails, type RunDetails, type RunSummary, type Settings, type SettingsPatch } from '@subherd/engine/browser'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Bridge, Connection } from '../src/bridge.js'

const tokens = (output: number) => ({ input: 0, output, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 })
export const NOW = new Date('2026-12-27T12:00:00').getTime()

/** The styles, which tests otherwise leave out. */
export const theme = readFileSync(join(import.meta.dirname, '../src/theme.css'), 'utf8').replace(/\/\*.*?\*\//gs, '')
export const useTheme = () => { const style = document.createElement('style'); style.textContent = theme; document.head.append(style) }

export const card = (over: Partial<Card> = {}): Card => ({
  id: 'a1', sessionId: 's1', agentType: 'my-bug-finder', isBuiltIn: false, title: 'Check the checkout', status: 'working', over: false, progress: 50, step: null, planChanged: false,
  activity: 'Running tests', action: null, facts: null, tokens: tokens(500_000), roundTokens: tokens(210_000), toolCalls: 45, rounds: 1, overLimit: null, stoppedAtLimit: false, usual: null, rating: null,
  startedAt: NOW - 580_000, endedAt: null, ...over,
})
export const finished = (over: Partial<Card> = {}): Card => card({ status: 'finished', over: true, progress: 100, endedAt: NOW, ...over })

export function board(projects: { name: string; running?: Card[]; finished?: Card[]; finishedCount?: number }[], over: Partial<Board> = {}): Board {
  const list = projects.map(({ name, running = [], finished = [], finishedCount = finished.length }) => ({ path: `/work/${name}`, name, running, finished, finishedCount })).sort(byName)
  return { projects: list, runningCount: list.reduce((n, p) => n + p.running.filter((c) => !c.over).length, 0), today: { tokens: tokens(1_200_000) }, problems: [], offersAddon: false, feedback: [], detailsAt: 1, ...over }
}

export const feedback = (over: Partial<FeedbackItem> = {}): FeedbackItem => ({
  id: 'i1', label: 'This run', agentType: 'my-bug-finder', what: '"Run the tests" failed 3 times.', todo: 'Open the evidence to see why.', evidence: [{ runId: 'a1', callIds: ['c1'] }], ...over,
})

export const roundDetails = (over: Partial<RoundDetails> = {}): RoundDetails => ({
  index: 0, startedAt: NOW - 580_000, endedAt: NOW, status: 'working', progress: 50, checklist: { steps: ['Read the brief', 'Write tests'], current: 2, revised: false }, tokens: 210_000, toolCalls: 3,
  tools: [{ name: 'Bash', count: 2, failed: 1 }, { name: 'Edit', count: 1, failed: 0 }], files: ['/work/shop/cart.ts'], errors: [{ callId: 'c1', at: NOW - 60_000, text: 'Run the cart tests' }],
  tokensOverTime: [{ at: NOW - 500_000, total: 100_000 }, { at: NOW, total: 210_000 }], request: 'Fix the cart total', earlier: 0,
  work: [{ kind: 'said', at: NOW - 70_000, text: 'The total is wrong.', step: 1 }, { kind: 'did', at: NOW - 65_000, endedAt: NOW - 60_000, callId: 'c1', tool: 'Bash', text: 'Run the cart tests', target: 'npm', failed: true, step: 1 }, { kind: 'did', at: NOW - 5_000, callId: 'c2', tool: 'Edit', text: 'Editing cart.ts', target: '/work/shop/cart.ts', failed: false, step: 2 }], ...over,
})
export const details = (over: Partial<RunDetails> = {}): RunDetails => ({
  id: 'a1', agentType: 'my-bug-finder', title: 'Check the checkout', model: 'opus', project: '/work/shop', status: 'working', tokens: { input: 1_000, output: 20_000, cacheRead: 300_000, cacheWrite5m: 4_000, cacheWrite1h: 1_000 },
  startedAt: NOW - 580_000, endedAt: NOW, rounds: [roundDetails()], nested: [], fromLog: true, ...over,
})

/** What an agent could write as its lesson after it read something harmful. */
export const HOSTILE: [name: string, text: string][] = [
  ['HTML', '<img src=x onerror="alert(1)"><script>alert(2)</script><b>bold</b>'], ['commands for a terminal', 'a\x1b]0;evil\x07\x1b[2J\x1b[31mb\x9b2J'],
  ['text from right to left', '\u202eevil\u2066 \u05e9\u05dc\u05d5\u05dd \u0645\u0631\u062d\u0628\u0627'], ['10,000 letters', 'x'.repeat(10_000)],
]

export const past = (over: Partial<RunSummary> = {}): RunSummary => ({
  id: 'p1', sessionId: 's0', project: '/work/shop', agentType: 'my-bug-finder', title: 'Check the checkout', startedAt: NOW - 7_200_000, endedAt: NOW - 7_000_000, status: 'finished', tokens: tokens(90_000), rounds: [], ...over,
})

export class FakeBridge implements Bridge {
  platform = 'darwin'
  addonCommand = "claude plugin marketplace add '/a folder/addon' && claude plugin install it"
  removeCommand = 'claude plugin uninstall it'
  typeIn = 'a terminal'
  version = '1.2.3'
  /** Of somebody who has answered the question about the limit. */
  settings: Settings = { ...DEFAULT_SETTINGS, limitAsked: true }
  patches: SettingsPatch[] = []
  refuse = false
  private readonly watching = new Set<(s: Settings) => void>()
  onSettings(l: (s: Settings) => void) { this.watching.add(l); l(this.settings); return () => { this.watching.delete(l) } }
  async changeSettings(patch: SettingsPatch) {
    this.patches.push(patch); if (this.refuse) throw new Error('no')
    this.settings = applyPatch(this.settings, patch); for (const l of this.watching) l(this.settings)
  }
  retried = 0
  private readonly boards = new Set<(b: Board) => void>()
  private readonly connections = new Set<(c: Connection, problem?: string) => void>()
  constructor(private board?: Board, private connection: Connection = 'live') {}
  onBoard(l: (b: Board) => void) { this.boards.add(l); if (this.board) l(this.board); return () => { this.boards.delete(l) } }
  onConnection(l: (c: Connection, problem?: string) => void) { this.connections.add(l); l(this.connection); return () => { this.connections.delete(l) } }
  send(b: Board) { this.board = b; for (const l of this.boards) l(b) }
  connect(c: Connection, problem?: string) { this.connection = c; for (const l of this.connections) l(c, problem) }
  asked: string[] = []
  details = new Map<string, RunDetails>()
  history: RunSummary[] = []
  found: string[][] = []
  /** How many of the next reads fail. */
  misses = 0
  getDetails = async (id: string, find: string[] = []) => { this.asked.push(id); this.found.push(find); if (this.misses-- > 0) throw new Error('no'); return this.details.get(id) ?? null }
  getHistory = async () => this.history
  lessons: AgentLessons[] = []
  getLessons = async () => this.lessons
  ratings: [string, Rating | null][] = []
  /** With a list here, saves wait in it until the test ends them. */
  saves?: ((failed?: boolean) => void)[]
  async rate(id: string, rating: Rating | null) {
    if (this.refuse) throw new Error('no')
    this.ratings.push([id, rating]); if (this.saves) await new Promise<void>((yes, no) => { this.saves!.push((failed) => { if (failed) no(new Error('no')); else yes() }) })
    this.rated(id, rating)
  }
  /** What the engine does after a rating, given here or in another version. */
  rated(id: string, rating: Rating | null) {
    const set = (c: Card) => (c.id === id ? { ...c, rating } : c), run = this.details.get(id); if (run) this.details.set(id, { ...run, rating: rating ?? undefined })
    if (this.board) this.send({ ...this.board, detailsAt: this.board.detailsAt + 1, projects: this.board.projects.map((p) => ({ ...p, running: p.running.map(set), finished: p.finished.map(set) })) })
  }
  dismissals: [string, boolean][] = []
  private every?: FeedbackItem[]
  async dismiss(id: string, dismissed: boolean) {
    if (this.refuse) throw new Error('no')
    this.every ??= this.board!.feedback; this.dismissals.push([id, dismissed])
    const gone = new Map(this.dismissals); this.send({ ...this.board!, feedback: this.every.filter((i) => !gone.get(i.id)) })
  }
  retry() { this.retried++ }
  private readonly offers = new Set<(problem?: string) => void>()
  onAddonProblem(l: (problem?: string) => void) { this.offers.add(l); return () => { this.offers.delete(l) } }
  addonFails(problem?: string) { for (const l of this.offers) l(problem) }
  private readonly openers = new Set<(id: string) => void>()
  /** Only some homes of the screens can ask for a run. */
  onOpenRun?(l: (id: string) => void) { this.openers.add(l); return () => { this.openers.delete(l) } }
  openRun(id: string) { for (const l of this.openers) l(id) }
  private readonly settingsOpeners = new Set<() => void>()
  onOpenSettings(l: () => void) { this.settingsOpeners.add(l); return () => { this.settingsOpeners.delete(l) } }
  openSettings() { for (const l of this.settingsOpeners) l() }
}
