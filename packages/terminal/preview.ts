// Shows the terminal cards with made-up agents, until a key is pressed. Never put real log content here.
import { WriteStream } from 'node:tty'
import type { Card, TokenCounts } from '@subherd/engine/browser'
import { BODIES, type BodyName } from '../ui/src/mascots/bodies.js'
import { COLOURS, looksFor, type ColourName } from '../ui/src/mascots/looks.js'
import { CARD, drawCard, drawRow } from './src/cards.js'
import type { Depth } from './src/colour.js'
import { columnsOf, Grid } from './src/grid.js'
import { redraw } from './src/screen.js'

const MIN = 60_000
const start = Date.now()
const tokens = (n: number): TokenCounts => ({ input: 0, output: n, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 })
function stepAt(progress: number | null): Card['step'] {
  for (let of = 2; progress !== null && progress < 100 && of <= 20; of++) for (let done = 0; done < of; done++) if (Math.round((done / of) * 100) === progress) return { number: done + 1, of }
  return null
}
const agent = (agentType: string, activity: string, progress: number | null, k: number, minutes: number, over: Partial<Card> = {}): Card => ({
  id: agentType, sessionId: 's', agentType, isBuiltIn: false, title: activity, status: 'working', over: false, progress, step: stepAt(progress), planChanged: false, activity, action: null, facts: null,
  tokens: tokens(k * 1_000), roundTokens: tokens(k * 1_000), toolCalls: 20, rounds: 1, overLimit: null, stoppedAtLimit: false, usual: null, rating: null, startedAt: start - minutes * MIN, endedAt: null, ...over,
})
const over = (status: Card['status'], minutes = 3): Partial<Card> => ({ status, over: true, endedAt: start - minutes * MIN })

const AGENTS: Card[] = [
  agent('fullstack-engineer', 'Writing tests', 50, 84, 3.2, { action: 'Editing cart.test.ts' }),
  agent('task-checker', 'Check the login page', 100, 58, 8, over('finished')),
  agent('qa-bug-hunter', 'Test the checkout', 75, 210, 9.7, { ...over('failed'), rounds: 3 }),
  agent('sales-marketing-master', 'Rewriting the headline', 0, 12, 0.6),
  agent('security-auditor', 'Searching files', null, 152, 11, { facts: '78 tool calls' }),
  agent('ux-ui-designer', 'Drawing the empty states', 20, 46, 2.1, { planChanged: true }),
  agent('improvement-master', 'Scoring the last runs', 83, 95, 6.3, { status: 'quiet' }),
  agent('devops-engineer', 'Running npm', 60, 131, 14, { status: 'long-step', openCall: { name: 'Bash', startedAt: start - 12 * MIN } }),
  agent('solution-architect', 'Comparing two databases', 33, 1_240, 95, { overLimit: 1_000_000 }),
  agent('general-purpose', 'Reading notes.md', null, 38, 1.4, { facts: '12 tool calls' }),
  agent('growth-marketer', 'Plan the launch week', 60, 88, 30, over('stopped', 20)),
  agent('market-researcher', 'Find three competitors', null, 143, 90, over('ended', 35)),
  agent('翻译助手', '翻译说明文件', 0, 3, 0.2),
  agent('release-🚀-manager', 'Writing the changelog', 88, 64, 7),
  agent('code-reviewer', 'Reading a page', null, 71, 5, { status: 'quiet' }),
  agent('data-analyst', 'Add up the orders', 100, 420, 40, over('finished', 12)),
  agent('a-name-that-is-much-too-long-for-a-card', 'And so is this activity, by a lot', 43, 27, 2.6),
  agent('web-fetch', 'Read the release notes', 40, 9, 70, over('failed', 60)),
]
// Each creature once. The first ten names have their own; the others would only get theirs by chance.
const bodies = Object.keys(BODIES) as BodyName[], colours = Object.keys(COLOURS) as ColourName[]
const LOOKS = looksFor(AGENTS.map((a) => a.agentType), Object.fromEntries(AGENTS.slice(10).map((a, i) => [a.agentType, { body: bodies[10 + i]!, colour: colours[(i * 3 + 1) % colours.length]! }])))

/** All cards, and below them the same agents as rows. */
function picture(width: number, beat: number): Grid {
  const now = start + beat * 1_000
  const columns = Math.max(1, Math.floor((width + 1) / (CARD.width + 1)))
  const below = Math.ceil(AGENTS.length / columns) * CARD.height + 1
  const g = new Grid(width, below + AGENTS.length)
  const longest = Math.max(...AGENTS.map((a) => columnsOf(a.agentType)))
  AGENTS.forEach((card, i) => {
    const selected = i === 1
    drawCard(g, (i % columns) * (CARD.width + 1), Math.floor(i / columns) * CARD.height, { card, look: LOOKS.get(card.agentType)!, now, beat, selected, still: false })
    drawRow(g, 0, below + i, width, { card, now, selected, longest })
  })
  return g
}

const { stdin, stdout } = process
if (stdout.isTTY && stdin.isTTY) {
  const PAGE_SECONDS = 6
  let beat = 0
  const draw = () => {
    const lines = picture(stdout.columns, beat).lines(stdout.getColorDepth() as Depth)
    // A small window shows one page after the other.
    const page = Math.max(CARD.height, Math.floor((stdout.rows - 1) / CARD.height) * CARD.height)
    const from = lines.length <= stdout.rows - 1 ? 0 : (Math.floor(beat / PAGE_SECONDS) % Math.ceil(lines.length / page)) * page
    stdout.write(redraw([...lines.slice(from, from + stdout.rows - 1), 'Any key ends this.']))
  }
  const timer = setInterval(() => { beat++; draw() }, 1_000)
  // Also runs after an error, so the terminal can always be used again. The cursor comes first, because the other step can fail.
  process.on('exit', () => { stdout.write('\x1b[?25h\x1b[?1049l'); stdin.setRawMode(false) })
  const end = () => { clearInterval(timer); process.exit() }
  stdin.setRawMode(true)
  stdin.once('data', end)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, end)
  stdout.on('resize', draw)
  stdout.write('\x1b[?1049h\x1b[?25l')
  draw()
} else {
  // Without a terminal: one picture, and colours only when FORCE_COLOR asks for them.
  const g = picture(3 * CARD.width + 2, 0)
  const lines = process.env.FORCE_COLOR ? g.lines(WriteStream.prototype.getColorDepth(process.env) as Depth) : g.plain()
  stdout.write(`${lines.join('\n')}\n`)
}
