import { addonScopes, APP_ID, createEngine, Dashboard, defaultClaudeDir, defaultDataDir, isSwitchedOff, pluginsDirOf, renderList, SettingsStore, whyRefused } from '@subherd/engine'
import { addonCommands, ENABLE_COMMAND, removeFromProject, UPDATE_COMMAND } from '@subherd/host/addon'
import { offerAddon } from '@subherd/host/addon-offer'
import { version } from '../package.json'
import { runTerminal } from './app.js'

const helpFor = (command: string) => `Shows what your Claude Code subagents are doing.

Usage: ${command} [options]
       ${command} addon           Say how to install the add-on that gives real percentages
       ${command} addon --remove  Say how to remove it
       ${command} notes           Say whether agents get a note when a call keeps failing
       ${command} notes on        Give them notes. This needs the add-on
       ${command} notes off       Give them none

  --still     Mascots don't move
  --no-mouse  Leave clicks and the wheel to the terminal, to mark text as usual
  --plain     Print the list once and end, also for screen readers
  --version   Show the version
  --help      Show this help

Keys
  Arrows              Move between agents, or scroll
  Page Up, Page Down  Move by a page
  Home, End           Go to the first or the last
  Enter               Open an agent, a list of finished runs, or evidence
  Esc                 Go back
  f                   Go to the feedback and back
  u, d                Rate a finished run as good or poor; the same key again takes it back
  x, z                Dismiss feedback, and undo it
  o                   Hide the offer to show percentages
  q, Ctrl+C           Quit

Mouse, on Mac and Linux
  Click               Open an agent, a list or evidence, or use a key named in the last line
  Wheel               Move up and down
  To mark text, hold Fn in Apple's Terminal or Shift in many others.
  In VS Code on a Mac, start with --no-mouse for that.
`
const OPTIONS = ['--still', '--no-mouse', '--plain', '--version', '--help']

interface Outside { stdin: NodeJS.ReadStream; stdout: NodeJS.WriteStream; stderr: NodeJS.WriteStream; env: NodeJS.ProcessEnv; platform: NodeJS.Platform }

const write = (stream: NodeJS.WriteStream, text: string) => new Promise<void>((done) => { stream.write(text, () => done()) })

async function printList(stdout: NodeJS.WriteStream): Promise<void> {
  const engine = createEngine()
  await engine.start()
  const { hideBuiltIn } = await new SettingsStore(defaultDataDir()).load()
  const state = engine.getState()
  const projects = state.projects.map((p) => ({ ...p, sessions: p.sessions.map((s) => ({ ...s, runs: s.runs.filter((r) => !hideBuiltIn || !r.meta.isBuiltIn) })) }))
  // When this leaves nothing, all there was is hidden.
  const none = state.projects.some((p) => p.sessions.some((s) => s.runs.length)) ? 'Only hidden built-in agents in the last 24 hours.' : undefined
  await write(stdout, `${renderList({ ...state, projects }, Date.now(), undefined, none).join('\n')}\n`)
  await engine.stop()
}

/**
 * The folders in which pnpm, yarn and Bun put what they only run once. The place of the app's own files says it more surely than
 * the variables, which every program started from there inherits. The one of Bun was not tried.
 */
const RUN_ONCE: [RegExp, string][] = [
  [/[\\/]dlx(-\d+|([\\/][^\\/]+){1,2})[\\/]node_modules[\\/]\.pnpm[\\/]/, 'pnpm dlx'], [/[\\/]dlx-\d+[\\/]/, 'yarn dlx'], [/[\\/]bunx-\d+-[^\\/]+[\\/]/, 'bunx'],
]

/**
 * What the user types to run this app. Whoever started it with npx has no `subherd` command. npm 10 and 11 say so to what
 * they run with these two variables; programs started from there inherit them, so the script has to name this app. `place` is where
 * the app's own files are.
 */
function commandFor(env: NodeJS.ProcessEnv, place: string): string {
  const runner = RUN_ONCE.find(([folder]) => folder.test(place))?.[1]
    ?? (env.npm_lifecycle_event === 'npx' && new RegExp(`^"?${APP_ID}"?( |$)`).test(env.npm_lifecycle_script ?? '') ? 'npx' : undefined)
  return runner ? `${runner} ${APP_ID}` : APP_ID
}

/** Prints what to type to install the add-on, or only what to type to remove it, and runs neither. Looks first at what is installed. */
async function printAddon(removes: boolean, source: string, { stdout, stderr, env, platform }: Outside): Promise<number> {
  const dataDir = defaultDataDir(), claudeDir = defaultClaudeDir(), { removeCommand, typeIn } = addonCommands(dataDir, platform)
  const scopes = await addonScopes(pluginsDirOf(claudeDir)) ?? [], inProjects = scopes.filter((s) => s === 'project' || s === 'local'), isManaged = scopes.includes('managed')
  const fromProjects = inProjects.length ? `To remove the add-on from one project, type this in ${typeIn}, in the folder of that project:\n\n${inProjects.map(removeFromProject).join('\n')}\n\n` : ''
  if (removes) {
    if (isManaged && scopes.length === 1) { await write(stdout, 'Your organisation installed the add-on, so only your organisation can remove it.\n'); return 0 }
    const which = inProjects.length ? 'the add-on that is installed for all projects, and where it came from' : 'the add-on'
    await write(stdout, `${fromProjects}To remove ${which}, type this in ${typeIn}:\n\n${removeCommand}\n\n${isManaged ? 'Your organisation installed the add-on too, and only your organisation can remove that one.\n\n' : ''}Claude Code sessions that are already open keep it until they restart.\n`)
    return 0
  }
  const toRemove = `To see how to remove it: ${commandFor(env, source)} addon --remove\n`
  if (scopes.length > inProjects.length) {
    // It may have been installed from the copy in the data folder. If that is gone, no update could work. Which source it has stands in one more file of Claude Code, so the copy is made for all.
    const { problem } = await offerAddon({ source, dataDir, platform })
    const enable = await isSwitchedOff(claudeDir) ? `To switch it on, type this in ${typeIn}:\n\n${ENABLE_COMMAND}\n\n` : ''
    await write(stdout, `The add-on is installed already${enable && ', but switched off'}.\n\n${enable}To get its newest version, type this in ${typeIn}:\n\n${UPDATE_COMMAND}\n\n${toRemove}`)
    if (problem !== undefined) await write(stderr, `${problem}\n`)
    return problem === undefined ? 0 : 1
  }
  const { command, problem } = await offerAddon({ source, dataDir, platform })
  if (problem !== undefined) { await write(stderr, `${problem}\n`); return 1 }
  await write(stdout, `${inProjects.length ? 'The add-on is installed for some projects only.\n\n' : ''}A small add-on for Claude Code asks every subagent to write down its steps, so the dashboard can show a percentage.
It also gives an agent a short note when a call keeps failing. To switch that off: ${commandFor(env, source)} notes off
It costs tokens in every project: about 250 more each time a subagent calls Claude, which is about
once per tool call. Most are read from the cache. The steps that it writes come on top. With 50
calls that makes about 12,500 to 17,500 tokens. This is calculated, not measured.
To add it${inProjects.length ? ' for all projects' : ''}, type this in ${typeIn}:

${command}

${fromProjects}${toRemove}`)
  return 0
}

/** Says whether agents get notes, after changing it when there is something to change. */
async function printNotes(change: string | undefined, { stdout, stderr }: Outside): Promise<number> {
  const store = new SettingsStore(defaultDataDir())
  try {
    const { agentNotes } = await (change === undefined ? store.load() : store.change({ agentNotes: change === 'on' }))
    await write(stdout, `Notes for agents are ${agentNotes ? 'on' : 'off'}.\n`)
    return 0
  } catch {
    await write(stderr, "The setting could not be saved. Its file is in use, or can't be written.\n")
    return 1
  }
}

/** Runs the app with these arguments and gives its exit code. `addon` is the folder with the add-on among the app's own files. */
export async function run(args: string[], outside: Outside, addon: string): Promise<number> {
  const { stdin, stdout, stderr, env, platform } = outside
  // A reader that has gone away, like `head`, is no reason to crash.
  for (const stream of [stdout, stderr]) stream.on('error', () => {})
  const [first, option, ...more] = args, refused = whyRefused(defaultDataDir()), command = commandFor(env, addon), help = helpFor(command)
  if (first === 'addon' && !more.length) {
    if (option === undefined && refused !== undefined) { await write(stderr, `${refused}\n`); return 1 }
    if (option === undefined || option === '--remove') return printAddon(option === '--remove', addon, outside)
    if (option === '--help') { await write(stdout, help); return 0 }
  }
  if (first === 'notes' && !more.length && (option === undefined || option === 'on' || option === 'off')) {
    if (refused !== undefined) { await write(stderr, `${refused}\n`); return 1 }
    return printNotes(option, outside)
  }
  if (args.some((a) => !OPTIONS.includes(a))) {
    // When each word is known by itself, it is the line as a whole that can't be used.
    const wrong = args.find((a) => ![...OPTIONS, 'addon', '--remove', 'notes', 'on', 'off'].includes(a)) ?? args.join(' ')
    await write(stderr, `Unknown option: ${wrong}\n\n${help}`)
    return 1
  }
  if (args.includes('--help')) { await write(stdout, help); return 0 }
  if (args.includes('--version')) { await write(stdout, `${version}\n`); return 0 }
  if (refused !== undefined) { await write(stderr, `${refused}\n`); return 1 }
  // Node would print the error itself, and it could hold text from a log.
  let crash!: (error: unknown) => void
  const crashed = new Promise<never>((_, reject) => { crash = reject })
  process.on('uncaughtException', crash)
  try {
    const plain = args.includes('--plain') || !stdout.isTTY || !stdin.isTTY || env.TERM === 'dumb'
    // By the code of Node 22 no clicks arrive on Windows, and asking for them would only keep the user from marking text.
    const mouse = platform !== 'win32' && !args.includes('--no-mouse')
    await Promise.race([crashed, plain ? printList(stdout) : runTerminal({ stdin, stdout, dashboard: new Dashboard(), still: args.includes('--still'), mouse, command })])
    return 0
  } catch {
    // What gives the terminal back has to arrive before the process ends.
    await write(stdout, '')
    await write(stderr, 'Something went wrong, so the dashboard had to stop.\n')
    return 1
  } finally { process.off('uncaughtException', crash) }
}
