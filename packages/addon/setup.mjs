// Installs or removes the checklist add-on through Claude Code's own plugin commands.
// Usage: node setup.mjs install | remove | status     (CLAUDE_BIN picks another copy of Claude Code)
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

export const NAME = 'subherd'
const ID = `${NAME}@${NAME}`
/** Only tried with 2.1.358. Copies from before 2.1 are refused rather than guessed about. */
const OLDEST = [2, 1]

const ABOUT = `This adds a small add-on to Claude Code, in your user settings.
- What it does: asks every subagent to write its steps, so the dashboard can show a real percentage, and gives one a short note when a call keeps failing.
- It costs tokens in every project. docs/how-it-works.md says how many.
- Where it applies: every project on this computer, in sessions you start from now on.
- To undo it: npm run addon -- remove`

/** `run` calls Claude Code and gives { code, text }. Returns whether the wanted state was reached. */
export async function setup(action, { run, ask, say, folder }) {
  if (!['install', 'remove', 'status'].includes(action)) { say('Use: npm run addon -- install | remove | status'); return false }

  const version = /(\d+)\.(\d+)\.\d+/.exec(run('--version').text)
  if (!version) { say("Can't find Claude Code. Install it, or set CLAUDE_BIN to its location."); return false }
  const [major, minor] = [Number(version[1]), Number(version[2])]
  if (major < OLDEST[0] || (major === OLDEST[0] && minor < OLDEST[1])) {
    say(`Claude Code ${version[0]} is too old for the add-on. Update it with "claude update", then try again.`)
    return false
  }

  const listOf = (...args) => {
    const { code, text } = run(...args, '--json')
    if (code) return undefined
    try { const list = JSON.parse(text); return Array.isArray(list) ? list : undefined } catch { return undefined }
  }
  const state = () => {
    const plugins = listOf('plugin', 'list')
    if (!plugins) return undefined
    const found = plugins.filter((p) => p.id === ID)
    return found.length ? (found.some((p) => p.enabled) ? 'on' : 'off') : 'none'
  }
  const reason = (...steps) => steps.filter((s) => s.code).map((s) => s.text.trim()).filter(Boolean).join(' ') || 'Claude Code gave no reason.'
  const before = state()
  if (!before) { say("Claude Code didn't list its plugins, so nothing was changed."); return false }

  if (action === 'status') {
    say({ on: 'The add-on is installed.', off: 'The add-on is installed but switched off. To switch it on: npm run addon -- install', none: 'The add-on is not installed.' }[before])
    return before === 'on'
  }

  if (action === 'remove') {
    const steps = [...(before === 'none' ? [] : [run('plugin', 'uninstall', ID)]), run('plugin', 'marketplace', 'remove', NAME)]
    const gone = state() === 'none'
    say(gone ? 'The add-on is removed. Sessions that are already open keep it until they restart.' : `The add-on could not be removed: ${reason(...steps)}`)
    return gone
  }

  if (before === 'on') { say('The add-on is already installed.'); return true }
  // Adding a source replaces one with the same name, so remember it in case the installation fails.
  const sources = listOf('plugin', 'marketplace', 'list')
  if (!sources) { say("Claude Code didn't list its plugin sources, so nothing was changed."); return false }
  const old = sources.find((s) => s.name === NAME)
  say(ABOUT)
  if (!(await ask('Install it? (y/N) '))) { say('Nothing was changed.'); return false }
  let step = run('plugin', 'marketplace', 'add', folder)
  if (!step.code) step = run('plugin', 'install', ID)
  if (step.code || state() !== 'on') {
    say(`The add-on could not be installed: ${reason(step)}`)
    const oldPlace = old && (old.path ?? old.repo ?? old.url)
    if (!old) run('plugin', 'marketplace', 'remove', NAME)
    else if (oldPlace && oldPlace !== folder) run('plugin', 'marketplace', 'add', oldPlace)
    return false
  }
  say('The add-on is installed. New Claude Code sessions will use it.')
  return true
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bin = process.env.CLAUDE_BIN ?? 'claude'
  const run = (...args) => {
    // On Windows npm installs Claude Code as a .cmd file, which only starts through a shell.
    const shell = process.platform === 'win32'
    const quote = (s) => (shell ? `"${s}"` : s)
    const { status, stdout, stderr } = spawnSync(quote(bin), args.map(quote), { encoding: 'utf8', shell })
    return { code: status ?? 1, text: status ? `${stdout ?? ''}${stderr ?? ''}` : stdout }
  }
  const ask = async (question) => {
    if (process.argv.includes('--yes')) return true
    if (!process.stdin.isTTY) return false
    const lines = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await lines.question(question)
    lines.close()
    return /^y(es)?$/i.test(answer.trim())
  }
  process.exitCode = (await setup(process.argv[2], { run, ask, say: console.log, folder: join(import.meta.dirname, '../../dist/plugin') })) ? 0 : 1
}
