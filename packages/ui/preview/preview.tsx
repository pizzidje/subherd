// Shows the screens with made-up agents. Never put real log content here.
import { APP_ID, APP_NAME, applyPatch, DEFAULT_SETTINGS, limitOf, percent, stepOf, totalOf, type AgentLessons, type Board, type Card, type Checklist, type FeedbackItem, type Rating, type RoundDetails, type RunDetails, type RunSummary, type Settings, type TokenCounts, type WorkItem } from '@subherd/engine/browser'
import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '../src/App.js'
import type { Bridge } from '../src/bridge.js'

const MIN = 60_000
const STEPS = ['Read the brief', 'Read the code', 'Run the tests', 'Find the cause', 'Write a failing test', 'Fix it', 'Check the types', 'Run every test']
/** A list of so many steps, of which some are done. */
const listOf = (steps: number, done: number, revised = false): Checklist => ({ steps: STEPS.slice(-steps), current: Math.min(steps, done + 1), revised })
/** The shortest list of at least four steps that gives this percentage by the app's own rule, so that the two always fit together. */
function listFor(progress: number, revised: boolean): Checklist {
  if (progress === 100) return listOf(5, 5, revised)
  for (let steps = 4; steps <= STEPS.length; steps++) for (let done = 0; done < steps; done++) if (percent(listOf(steps, done)) === progress) return listOf(steps, done, revised)
  throw new Error(`No list of steps gives ${progress}%`)
}
const start = Date.now()
const tokens = (n: number): TokenCounts => ({ input: 0, output: n, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 })
const agent = (id: string, agentType: string, activity: string, progress: number | null, k: number, minutes: number, over: Partial<Card> = {}): Card => ({
  id, sessionId: 's', agentType, isBuiltIn: false, title: activity, status: 'working', over: false, progress, step: progress === null ? null : stepOf(listFor(progress, false), progress === 100 ? 'finished' : 'working'), planChanged: false, activity, action: null, facts: null,
  tokens: tokens(k * 1_000), roundTokens: tokens(k * 1_000), toolCalls: 20, rounds: 1, overLimit: null, stoppedAtLimit: false, usual: null, rating: null, startedAt: start - minutes * MIN, endedAt: null, ...over,
})
const over = (status: Card['status'], minutes = 3): Partial<Card> => ({ status, over: true, endedAt: start - minutes * MIN })

const TEN: Card[] = [
  agent('1', 'fullstack-engineer', 'Writing tests', 50, 84, 3.2),
  agent('2', 'qa-bug-hunter', 'Running the checkout tests', 75, 210, 9.7, { rounds: 3 }),
  agent('3', 'ux-ui-designer', 'Drawing the empty states', 20, 46, 2.1, { planChanged: true }),
  agent('4', 'general-purpose', 'Reading notes.md', null, 38, 1.4, { facts: '12 tool calls, usually about 45' }),
  agent('5', 'devops-engineer', 'Running npm', 60, 131, 14, { status: 'long-step', openCall: { name: 'Bash', startedAt: start - 12 * MIN } }),
  agent('6', 'solution-architect', 'Comparing two databases', 33, 67, 5.5),
  agent('7', 'security-auditor', 'Searching files', null, 152, 11, { facts: '78 tool calls, longer than usual' }),
  agent('8', 'improvement-master', 'Scoring the last runs', 83, 95, 6.3),
  agent('9', 'sales-marketing-master', 'Rewriting the headline', 0, 12, 0.6),
  agent('10', 'task-checker', 'Checking step 3', 67, 58, 4.4),
]
const DONE: Card[] = [
  agent('d1', 'fullstack-engineer', 'Add the login page', 100, 420, 40, over('finished', 12)),
  agent('d2', 'growth-marketer', 'Plan the launch week', 60, 88, 30, over('failed', 20)),
  agent('d3', 'market-researcher', 'Find three competitors', 40, 143, 50, over('stopped', 35)),
  agent('d4', 'web-fetch', 'Read the release notes', null, 9, 70, { ...over('ended', 60), isBuiltIn: true }),
]
const EVERY: Card[] = [
  agent('e1', 'fullstack-engineer', 'Writing tests', 50, 84, 3.2),
  agent('e2', 'devops-engineer', 'Running npm', 60, 131, 14, { status: 'long-step', openCall: { name: 'Bash', startedAt: start - 12 * MIN } }),
  agent('e3', 'solution-architect', 'Comparing two databases', 33, 67, 5.5, { status: 'quiet' }),
  agent('e4', 'general-purpose', 'Reading notes.md', null, 38, 1.4, { facts: '12 tool calls, usually about 45' }),
  agent('e5', 'task-checker', '100% complete', 100, 58, 8, over('finished')),
  agent('e6', 'qa-bug-hunter', 'Test the checkout', 75, 210, 9.7, over('failed')),
  agent('e7', 'ux-ui-designer', 'Draw the empty states', 20, 46, 6, over('stopped')),
  agent('e8', 'security-auditor', 'Look for open ports', null, 152, 90, over('ended', 62)),
]
const OTHERS = ['growth-marketer', 'market-researcher', 'web-fetch', 'code-reviewer', 'data-analyst', 'translator', 'release-manager', 'copywriter', 'Explore', 'Plan']

/** For the pictures of the store's page and the documents, with plain names. */
const SHOWN: Card[] = [
  agent('p1', 'test-writer', 'Writing tests', 50, 84, 3.2),
  agent('p2', 'bug-finder', 'Running the checkout tests', 75, 210, 8.2, { rounds: 3 }),
  agent('p3', 'designer', 'Drawing the empty states', 20, 46, 2.1),
  agent('p4', 'general-purpose', 'Reading notes.md', null, 38, 1.4, { facts: '12 tool calls, usually about 45' }),
  agent('p5', 'updater', 'Running npm', 60, 131, 14, { status: 'long-step', openCall: { name: 'Bash', startedAt: start - 12 * MIN } }),
  agent('p6', 'architect', 'Comparing two databases', 33, 67, 5.5),
]
const SHOWN_DONE: Card[] = [
  agent('d1', 'test-writer', 'Add the login page', 100, 420, 40, over('finished', 12)),
  agent('p7', 'designer', 'Plan the launch week', 60, 88, 30, over('failed', 20)),
  agent('p8', 'researcher', 'Find three competitors', 40, 143, 50, over('stopped', 35)),
]
const projects = (list: { name: string; running: Card[]; finished?: Card[] }[]): Board => ({
  projects: list.map(({ name, running, finished = [] }) => ({ path: `/work/${name}`, name, running, finished, finishedCount: finished.length })),
  runningCount: list.reduce((n, p) => n + p.running.filter((c) => !c.over).length, 0), today: { tokens: tokens(1_240_000) }, problems: [], offersAddon: false, feedback: [], detailsAt: 0,
})
const SCENES: Record<string, Board> = {
  Pictures: projects([{ name: 'my-shop', running: SHOWN, finished: SHOWN_DONE }]),
  'Ten agents': projects([{ name: 'landing-page', running: TEN.slice(7) }, { name: 'my-shop', running: TEN.slice(0, 7), finished: DONE }]),
  'Every status': projects([{ name: 'every-status', running: EVERY }]),
  '20 small cards': projects([{ name: 'my-shop', running: [...TEN, ...OTHERS.map((n, i) => agent(`o${i}`, n, ['Reading a page', 'Editing App.tsx', 'Searching the web'][i % 3]!, i % 3 ? percent(listOf(8, i % 8)) : null, 20 + i * 13, i + 1, i % 3 ? {} : { facts: `${i + 4} tool calls` }))] }]),
  'Nothing running': { ...projects([]), offersAddon: true },
}

/** What each made-up agent does next, so the preview moves like the real thing. */
const DOING: { text: string; tool: string; target?: string; lines?: { added: number; removed: number } }[] = [
  { text: 'Run the checkout tests', tool: 'Bash', target: 'npm' }, { text: 'Reading cart.ts', tool: 'Read', target: '/work/my-shop/src/cart.ts' }, { text: 'Searching files for "applyDiscount"', tool: 'Grep' },
  { text: 'Editing cart.test.ts', tool: 'Edit', target: '/work/my-shop/test/cart.test.ts', lines: { added: 14, removed: 3 } }, { text: 'Check the types', tool: 'Bash', target: 'npx' }, { text: 'Reading docs.example.com', tool: 'WebFetch' },
  { text: 'List the changed files', tool: 'Bash', target: 'git' }, { text: 'Searching the web for "round half up"', tool: 'WebSearch' }, { text: 'Editing README.md', tool: 'Edit', target: '/work/my-shop/README.md', lines: { added: 6, removed: 0 } },
]
const SAYING = ['The total is rounded too early, so a discount code can be one cent off.', 'Two tests still fail. Both use a price with three decimals.', 'That fixed it. I will run the whole suite once more.']

/** Runs with trouble: after its third failed call the agent got a note, and the finished one says what would have helped. */
const NOTED = ['2', 'd1'], NOTED_CALLS = [4, 15, 26], NOTED_CALL = DOING[0]!, LESSON = 'The checkout tests need a build first. Say so in the task, with the command `npm run build`.'

function workOf(c: Card, now: number): WorkItem[] {
  const end = c.endedAt ?? now
  const n = Math.min(60, Math.floor((end - c.startedAt) / 9_000))
  return Array.from({ length: n }, (_, i): WorkItem[] => {
    const at = c.startedAt + i * 9_000
    const running = i === n - 1 && !c.over
    const did: WorkItem = { kind: 'did', at, ...(running ? {} : { endedAt: at + 1_000 + (i % 5) * 1_300 }), callId: `${c.id}-${i}`, ...DOING[(i + c.id.length) % DOING.length]!, failed: !running && i % 11 === 4, ...(NOTED.includes(c.id) && NOTED_CALLS.includes(i) ? NOTED_CALL : {}) }
    const note: WorkItem[] = i === 26 && NOTED.includes(c.id) ? [{ kind: 'note', at: at + 6_000, text: `${APP_NAME} told it that "${NOTED_CALL.text}" has failed 3 times.` }] : []
    return i % 6 === 2 ? [{ kind: 'said', at, text: SAYING[(i / 6 | 0) % SAYING.length]! }, did, ...note] : [did, ...note]
  }).flat()
}

function detailsFor(c: Card, now: number): RunDetails {
  const list = c.progress === null ? undefined : listFor(c.progress, c.planChanged)
  const work = workOf(c, now).map((w, i, all) => ({ ...w, ...(list?.current ? { step: Math.min(list.current, Math.floor((i / all.length) * list.current) + 1) } : {}) }))
  const did = work.filter((w) => w.kind === 'did')
  const total = c.tokens.output
  const round: RoundDetails = {
    index: c.rounds - 1, startedAt: c.startedAt, endedAt: c.endedAt ?? now, status: c.status, progress: c.progress, tokens: total, toolCalls: did.length, earlier: 0, work,
    checklist: list,
    request: `${c.title}. Keep the change small, explain what you find, and do not touch the payment code.`,
    tools: [...new Set(did.map((d) => d.tool))].map((name) => ({ name, count: did.filter((d) => d.tool === name).length, failed: did.filter((d) => d.tool === name && d.failed).length })).sort((a, b) => b.count - a.count),
    files: ['/work/my-shop/src/cart.ts', '/work/my-shop/test/cart.test.ts'], errors: did.filter((d) => d.failed).map((d) => ({ callId: d.callId, at: d.at, text: d.text })),
    tokensOverTime: Array.from({ length: 20 }, (_, i) => ({ at: c.startedAt + ((i + 1) / 20) * ((c.endedAt ?? now) - c.startedAt), total: Math.round(total * ((i + 1) / 20) ** 1.4) })),
    ...(c.status === 'finished' ? { result: 'Discount codes no longer change the total by a cent.\n\nThe price was rounded before the discount. I moved the rounding to the end and added three tests. All 48 tests pass.' } : {}),
  }
  const earlier = Array.from({ length: c.rounds - 1 }, (_, index): RoundDetails => ({ ...round, index, status: 'finished', progress: 100, request: `Earlier request ${index + 1}`, result: 'Done.' }))
  return {
    id: c.id, agentType: c.agentType, title: c.title, model: 'opus', project: '/work/my-shop', status: c.status, startedAt: c.startedAt, endedAt: c.endedAt ?? now, rounds: [...earlier, round], fromLog: true, ...(c.id === 'd1' ? { lesson: LESSON } : {}),
    tokens: { input: total * 0.01, output: total * 0.09, cacheRead: total * 0.8, cacheWrite5m: total * 0.1, cacheWrite1h: 0 }, nested: c.agentType === 'fullstack-engineer' ? [{ id: '10', agentType: 'task-checker', title: 'Check the login page', status: 'working' }] : [],
  }
}

const FEEDBACK: FeedbackItem[] = [
  { id: 'f1', label: 'This run', agentType: 'qa-bug-hunter', what: '"Run the checkout tests" failed 3 times.', todo: 'Open the evidence to see why. Stop the agent if it keeps trying the same thing.', evidence: [{ runId: '2', callIds: ['2-4', '2-15', '2-26'] }] },
  { id: 'f2', label: 'This run', agentType: 'devops-engineer', what: '"Running npm" has been running for 12 min.', todo: 'Look at its Claude Code window. It may be waiting for your permission.', evidence: [{ runId: '5', callIds: ['5-59'] }] },
  { id: 'f3', label: 'Instructions', agentType: 'security-auditor', what: 'It kept reading the same file again in 4 runs.', todo: 'Tell it to write down what it needs the first time.', evidence: ['7', 'd1', 'd3'].map((runId) => ({ runId, callIds: [`${runId}-3`] })) },
  { id: 'f5', label: 'Instructions', agentType: 'fullstack-engineer', what: LESSON, todo: "If it is right, write it in your own words into the agent's instructions or the task you give it.", evidence: [{ runId: 'd1', callIds: ['d1-4', 'd1-15', 'd1-26'] }], fromAgent: true },
  { id: 'f4', label: 'Keep or discard', agentType: 'growth-marketer', what: 'It ran only once in the last 30 days.', todo: 'Keep it if you still need it. If not, consider removing its file.', evidence: [] },
]
const LESSONS: AgentLessons[] = [
  { agentType: 'qa-bug-hunter', score: { average: 4.2, count: 6 }, lessons: [{ kind: 'strength', text: 'Finds the cause before changing any code.' }, { kind: 'weakness', text: 'Forgets to test on a narrow screen.' }] },
  { agentType: 'ux-ui-designer', score: { average: 3.5, count: 2 }, lessons: [{ kind: 'weakness', text: 'Say which parts were not checked in the running app.' }] },
]
const ratings = new Map<string, Rating | null>()

function at(board: Board, now: number): Board {
  const rated = (c: Card): Card => ({ ...c, rating: ratings.get(c.id) ?? null })
  const feedback = board.runningCount ? FEEDBACK.filter((i) => !settings.dismissed.includes(i.id)) : []
  const move = (old: Card): Card => {
    const limit = limitOf(settings, old.agentType)
    const c = { ...old, overLimit: limit !== null && totalOf(old.tokens) > limit ? limit : null }
    if (c.status !== 'working') return c
    const latest = workOf(c, now).findLast((w) => w.kind === 'did')?.text ?? c.activity
    return c.progress === null ? { ...c, activity: latest } : { ...c, action: latest }
  }
  return { ...board, feedback, projects: board.projects.map((p) => ({ ...p, running: p.running.map(move).map(rated), finished: p.finished.map(rated) })) }
}

// Settings last until the preview is reloaded.
let settings: Settings = { ...DEFAULT_SETTINGS, limitAsked: !location.search.includes('new') }
const watching = new Set<(s: Settings) => void>()

const TASKS = ['Fix the cart total', 'Check the login page', 'Draw the empty states', 'Compare two databases', 'Write the release notes', 'Search for open ports', 'Rewrite the headline', 'Test the checkout on a phone']
const PAST: RunSummary[] = Array.from({ length: 260 }, (_, i) => {
  const { agentType } = [...TEN, ...DONE][(i * 5) % 14]!
  const endedAt = start - (i + 1) * 97 * MIN, k = 12 + ((i * 37) % 400)
  return {
    id: `past-${i}`, sessionId: 's', project: `/work/${i % 3 ? 'my-shop' : 'landing-page'}`, agentType, title: TASKS[(i * 3) % 8]!, startedAt: endedAt - (1 + ((i * 7) % 25)) * MIN, endedAt,
    status: i % 9 === 4 ? 'failed' : i % 13 === 6 ? 'stopped' : 'finished', tokens: tokens(k * 1_000), rounds: [],
  }
})

const bridgeFor = (board: Board): Bridge => {
  const listeners = new Set<() => void>()
  const changed = () => { for (const l of watching) l(settings); for (const l of listeners) l() }
  return {
  platform: 'preview', notifies: true, onConnection: (l) => { l('live'); return () => {} }, getHistory: async () => PAST, retry() {}, version: '1.2.3', addonCommand: `claude plugin marketplace add '/path/to/the/data/addon' && claude plugin install ${APP_ID}@${APP_ID}`, removeCommand: `claude plugin uninstall ${APP_ID}@${APP_ID}; claude plugin marketplace remove ${APP_ID}`, typeIn: 'a terminal',
  onSettings: (l) => { watching.add(l); l(settings); return () => { watching.delete(l) } },
  changeSettings: async (patch) => { settings = applyPatch(settings, patch); changed() },
  getLessons: async () => LESSONS,
  rate: async (id, rating) => { ratings.set(id, rating); changed() },
  dismiss: async (id, dismissed) => { settings = applyPatch(settings, { dismissed: { [id]: dismissed || null } }); changed() },
  onBoard: (l) => { const send = () => l(at(board, Date.now())); send(); listeners.add(send); const timer = setInterval(send, 1_000); return () => { listeners.delete(send); clearInterval(timer) } },
  getDetails: async (id) => { const c = [...Object.values(SCENES).flatMap((b) => b.projects), ...board.projects].flatMap((p) => [...p.running, ...p.finished]).findLast((c) => c.id === id); return c ? { ...detailsFor(c, Date.now()), rating: ratings.get(id) ?? undefined } : null },
  }
}

function Preview() {
  const asked = decodeURIComponent(location.hash.slice(1))
  const [scene, setScene] = useState(asked in SCENES ? asked : 'Ten agents')
  const bridge = useMemo(() => bridgeFor(SCENES[scene]!), [scene])
  return (
    <App bridge={bridge}>
      <div role="group" aria-label="Samples">
        <h3>Samples, only in this preview</h3>
        {Object.keys(SCENES).map((s) => <button key={s} type="button" aria-pressed={s === scene} onClick={() => { location.hash = s; setScene(s) }}>{s}</button>)}
      </div>
    </App>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Preview /></StrictMode>)
