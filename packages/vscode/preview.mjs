// Opens the installed VS Code with made-up agents, to click around in: npm run preview:vscode [-- --light]
// It has folders of its own and a stand-in for Claude Code, so nothing here can use tokens. Never put real log content here.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runnerImport } from 'vite'

const MIN = 60_000
const load = async (file) => (await runnerImport(join(import.meta.dirname, file), { configFile: false, logLevel: 'error' })).module
const [{ TestCode }, { FakeClaude, noted, says, user }, { fakeClaude }, { APP_NAME, HOME_VARIABLE }] = await Promise.all(['test/open-vscode.ts', '../engine/test/fake-claude.ts', '../host/test/fake-command.ts', '../engine/src/brand.ts'].map(load))

const NOTICE = 'This is only a preview: a stand-in answers here instead of Claude Code, and no tokens are used.'
const CART = `export interface Item { name: string; price: number; count: number }

/** What the basket costs, with a discount in percent. */
export function total(items: Item[], discount = 0): number {
  const sum = items.reduce((all, { price, count }) => all + price * count, 0)
  return Math.round(sum * (100 - discount)) / 100
}

export function describe(items: Item[]): string {
  if (!items.length) return 'Your basket is empty'
  return items.map(({ name, count }) => \`\${count} x \${name}\`).join(', ')
}
`
const DOING = [
  ['Bash', { command: 'npm test', description: 'Run the checkout tests' }], ['Read', { file_path: '/work/my-shop/cart.ts' }], ['Grep', { pattern: 'applyDiscount' }], ['Edit', { file_path: '/work/my-shop/cart.test.ts' }],
  ['Bash', { command: 'npx tsc', description: 'Check the types' }], ['Read', { file_path: '/work/my-shop/README.md' }],
]

/** Writes the logs that Claude Code would write. */
function makeAgents(fake) {
  const start = Date.now()
  let calls = 0
  const agent = (id, agentType, description, { project = 'my-shop', minutes = 3, tokens = 40, plan, step = 1, meta = {} } = {}) => {
    const folder = join(fake.claudeDir, 'projects', `-work-${project}`, 's1', 'subagents'), at = start - minutes * MIN
    mkdirSync(folder, { recursive: true })
    const log = join(folder, `agent-${id}.jsonl`)
    const add = (...rows) => fake.add(log, ...rows.map((r) => ({ cwd: `/work/${project}`, ...r })))
    const mark = (more) => writeFileSync(join(folder, `agent-${id}.meta.json`), JSON.stringify({ agentType, isBuiltIn: false, description, ...meta, ...more }))
    const did = (tool, input, o = {}) => {
      const call = `c${calls++}`
      add(says(call, { tool, input, output: 900, at: o.at, text: o.text }))
      if (!o.open) add({ ...user('', o.at), message: { content: [{ type: 'tool_result', tool_use_id: `t-${call}`, is_error: o.failed === true }] } })
    }
    let now = step
    mark()
    add(user(`${description}. Tell me what you changed.`, at), says(`first-${id}`, { output: tokens * 1_000, at, text: plan ? `[[plan]] ${plan.join(' | ')}\n[[step ${step}/${plan.length}]]` : 'I start with a look around.' }))
    return {
      add, mark, did,
      work() {
        // Every few calls it reaches its next step, and after the last one it begins again.
        const next = plan && calls % 3 === 0
        if (next) now = now % plan.length + 1
        did(...DOING[calls % DOING.length], next ? { text: `[[step ${now}/${plan.length}]]` } : {})
      },
    }
  }

  const working = [
    agent('w1', 'my-feature-builder', 'Add discounts to the basket', { minutes: 4, tokens: 84, plan: ['Read the brief', 'Write the tests', 'Build the discount', 'Clean up'], step: 3 }),
    agent('w2', 'my-bug-finder', 'Test the checkout', { minutes: 9, tokens: 210, plan: ['Read the code', 'Try every payment', 'Look for rounding mistakes', 'Report'], step: 2 }),
    agent('w3', 'general-purpose', 'Find where prices are rounded', { minutes: 2, tokens: 38, meta: { isBuiltIn: true } }),
    agent('w4', 'screen-painter', 'Draw the empty states', { project: 'landing-page', minutes: 6, tokens: 46, plan: ['Look at the screens', 'Sketch', 'Draw', 'Check the contrast', 'Hand over'], step: 2 }),
  ]
  for (const one of working) one.work()
  agent('l1', 'package-updater', 'Update the packages', { minutes: 14, tokens: 131 }).did('Bash', { command: 'npm install', description: 'Install the packages' }, { at: start - 12 * MIN, open: true })
  agent('q1', 'database-comparer', 'Compare two databases', { minutes: 4, tokens: 67, plan: ['List the needs', 'Compare', 'Decide'], step: 2 })

  const done = agent('d1', 'my-feature-builder', 'Add the login page', { minutes: 40, tokens: 420, plan: ['Read', 'Build', 'Test'], step: 3 })
  done.add(says('end-d1', { text: 'The login page works, and its tests pass.', at: start - 30 * MIN }))
  done.mark({ finished: true })
  const checked = agent('d2', 'step-checker', 'Check the login page', { minutes: 25, tokens: 58 })
  checked.add(says('end-d2', { text: 'Everything in the brief is there.', at: start - 22 * MIN }))
  checked.mark({ finished: true })
  const failed = agent('d3', 'launch-planner', 'Plan the launch week', { project: 'landing-page', minutes: 20, tokens: 88, plan: ['Read', 'Plan', 'Write'], step: 2 })
  for (const minutes of [18, 17, 16]) failed.did('Bash', { command: 'npm run dates', description: 'Work out the dates' }, { at: start - minutes * MIN, failed: true })
  // What the add-on adds after the third time, and the line that it asks for.
  failed.add(...noted(`t-c${calls - 1}`, start - 16 * MIN), says('lesson-d3', { text: '[[lesson]] Say in the brief that "npm run dates" needs the calendar file first.', at: start - 15.5 * MIN }))
  failed.add({ ...says('end-d3', { text: 'API Error', at: start - 15 * MIN }), isApiErrorMessage: true })
  failed.mark({ finished: true })
  agent('d4', 'rival-finder', 'Find three competitors', { minutes: 50, tokens: 143, plan: ['Search', 'Read', 'Compare'], step: 2 }).mark({ stoppedByUser: true })
  agent('d5', 'open-port-finder', 'Look for open ports', { minutes: 90, tokens: 152 })

  return working
}

/** Shows the list, a file and the dashboard beside each other. `end` removes everything again. */
export async function openPreview({ light = false } = {}) {
  const fake = new FakeClaude(), stops = []
  let code
  const removeNow = () => { for (const stop of stops.splice(0)) stop(); try { code?.removeNow() } finally { fake.remove() } }
  // Also after Ctrl+C and after a mistake in here.
  process.once('exit', removeNow)
  const end = async () => { try { await code?.remove() } finally { process.off('exit', removeNow); removeNow() } }
  try {
    const working = makeAgents(fake), bin = fakeClaude(fake.root, NOTICE, `console.log(${JSON.stringify(NOTICE)})`)
    code = new TestCode({ CLAUDE_CONFIG_DIR: fake.claudeDir, [HOME_VARIABLE]: fake.dataDir }, { 'workbench.colorTheme': light ? 'Default Light Modern' : 'Default Dark Modern', 'editor.minimap.enabled': false }, bin)
    writeFileSync(join(code.project, 'cart.ts'), CART)
    await code.start()
    let turn = 0
    const timer = setInterval(() => working[turn++ % working.length].work(), 4_000)
    stops.push(() => clearInterval(timer))

    const { page } = code
    await page.getByRole('treeitem', { name: 'cart.ts' }).dblclick()
    await page.getByRole('tab', { name: /^cart\.ts/ }).waitFor()
    await code.run(`${APP_NAME}: Open Dashboard`)
    // Once loaded, the page takes the focus, which would close the list of commands.
    await page.frameLocator('iframe.webview').frameLocator('#active-frame').locator('.card').first().waitFor({ timeout: 30_000 })
    await code.run('View: Move Editor into Right Group')
    await code.run('Subagents: Focus on Subagents View')
    // Away from the list, where a tooltip would cover it.
    await page.mouse.move(700, 600)
    return { code, end }
  } catch (error) {
    await end()
    throw error
  }
}

if (process.argv[1] === import.meta.filename) {
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  const stopped = new Promise((resolve) => { for (const s of signals) process.on(s, resolve) })
  console.log('Opening VS Code with made-up agents. Close its window or press Ctrl+C to end the preview.')
  const { code, end } = await openPreview({ light: process.argv.includes('--light') })
  // On a Mac, VS Code itself stays open without a window.
  await Promise.race([stopped, new Promise((resolve) => code.page.once('close', resolve))])
  await end()
  process.exit()
}
