import { execFile, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const isWindows = process.platform === 'win32'
/** Every sign that means something to the system's shell and may be in a folder name. */
export const ODD = isWindows ? "it's 100% & (x) ^ é" : `it's "odd" $HOME & \`x\` \\ é`

/** The same place on this computer as a folder on a network has it. Only on Windows. Not by the name `localhost`: a file's address leaves that one out, so Node can't start a program there. */
export const onNetwork = (path: string) => `\\\\127.0.0.1\\${path[0]}$${path.slice(2)}`

/** A stand-in for the `claude` command in its own folder. `code` runs in Node, with `args` holding what it was given. */
export function fakeClaude(root: string, help: string, code: string): string {
  const bin = join(root, 'bin'), script = join(bin, 'claude.mjs'); mkdirSync(bin)
  writeFileSync(script, `import * as fs from 'node:fs'\nconst args = process.argv.slice(2)\nif (args[0] === '--help') console.log(${JSON.stringify(help)})\nelse { ${code} }\n`)
  if (isWindows) writeFileSync(join(bin, 'claude.cmd'), `@"${process.execPath}" "${script}" %*\r\n`)
  else writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`, { mode: 0o755 })
  return bin
}

/** The Windows script waits for a key before it closes. The others can be over before the key arrives. */
const pressEnter = ({ stdin }: ChildProcess) => { stdin!.on('error', () => {}).end('\r\n') }

/** Starts a program where only `bin` and the system's own programs are found. */
export function run(program: string, args: string[], bin: string, { answer = pressEnter, cwd, env: more }: { answer?: (child: ChildProcess) => void; cwd?: string; env?: Record<string, string> } = {}): Promise<{ code: number; out: string }> {
  const path = isWindows ? [bin, ...['', '\\WindowsPowerShell\\v1.0'].map((folder) => `${process.env.SystemRoot}\\System32${folder}`)].join(';') : `${bin}:/usr/bin:/bin`
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH')), PATH: path, ...more }
  return new Promise((done) => {
    answer(execFile(program, args, { env, cwd, windowsVerbatimArguments: true }, (error, stdout) => done({ code: error ? Number(error.code) : 0, out: stdout })))
  })
}

/** Runs what a user would type in a terminal. */
export const type = (command: string, bin: string, answer?: (child: ChildProcess) => void) =>
  isWindows ? run('cmd.exe', ['/d', '/s', '/c', `"${command}"`], bin, { answer }) : run('/bin/sh', ['-c', command], bin, { answer })

/** Runs what a user would type in PowerShell. It gets the line in this form, so that nothing on the way there reads its signs. */
export const typeInPowerShell = (command: string, bin: string) => run('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], bin)

/** Types everything the app shows, in the terminal people have on their system: PowerShell on Windows, where the folder may hold a sign that only PowerShell needs quoted. */
export const typeAsShown = (command: string, bin: string) => (isWindows ? typeInPowerShell(command, bin) : type(command, bin))

/** A stand-in for `claude` that remembers its plugins, as far as the add-on needs it. `claude start-agent` says what a new subagent would be told. */
export function claudeWithPlugins(root: string): { bin: string; state(): { sources: Record<string, string>; plugins: string[] } } {
  const file = join(root, 'plugins.json')
  writeFileSync(file, '{"sources":{},"plugins":[]}')
  const bin = fakeClaude(root, '', `
    const file = ${JSON.stringify(file)}, state = JSON.parse(fs.readFileSync(file, 'utf8')), last = args.at(-1), line = args.slice(0, -1).join(' ')
    const read = (path) => JSON.parse(fs.readFileSync(path, 'utf8')), fail = () => { process.exit(1) }
    if (line === 'plugin marketplace add') state.sources[read(last + '/.claude-plugin/marketplace.json').name] = last
    else if (line === 'plugin marketplace remove') { if (!(last in state.sources)) fail(); delete state.sources[last] }
    else if (line === 'plugin install') { const [name, source] = last.split('@'); if (!(source in state.sources) || read(state.sources[source] + '/.claude-plugin/plugin.json').name !== name) fail(); state.plugins.push(last) }
    else if (line === 'plugin uninstall') { if (!state.plugins.includes(last)) fail(); state.plugins = state.plugins.filter((p) => p !== last) }
    else if (last === 'start-agent') for (const p of state.plugins) console.log(read(state.sources[p.split('@')[1]] + '/hooks/checklist.json').hookSpecificOutput.additionalContext)
    else fail()
    fs.writeFileSync(file, JSON.stringify(state))`)
  return { bin, state: () => JSON.parse(readFileSync(file, 'utf8')) as { sources: Record<string, string>; plugins: string[] } }
}
/** A data folder with every kind of sign that has made trouble, and that every system allows. */
export const TROUBLE = "José's $data"
