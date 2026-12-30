// Keeps secret values out of what a build says. The log of a release on GitHub is public, and GitHub itself only hides a value that
// stands there whole. electron-builder shows a hash of a password, and other programs repeat what they could not read.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { constants } from 'node:os'
import { resolve } from 'node:path'

export const CERTIFICATE = ['CSC_LINK', 'CSC_KEY_PASSWORD'], KEY_FOR_APPLE = ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']
/** An error of `statSync` would repeat the path, which can be a whole key by mistake. */
export const isFile = (path) => { try { return statSync(path).isFile() } catch { return false } }
/** What nobody may see: the values, and what is in the file that APPLE_API_KEY names. */
export function secretsOf(env) {
  const values = [...CERTIFICATE, ...KEY_FOR_APPLE].map((name) => env[name]), file = env.APPLE_API_KEY && resolve(env.APPLE_API_KEY)
  return file && isFile(file) ? [...values, readFileSync(file, 'utf8')] : values
}

/** Anything shorter would also be replaced within ordinary words. */
export const SHORTEST = 8
const HIDDEN = '***'
/** How a certificate names its owner. electron-builder says it for each app that it signs, and codesign in its errors. The signed app holds it anyway, but nobody has to find it in a public log. */
const SIGNER = /((?:Developer ID (?:Application|Installer)|Apple (?:Development|Distribution)): )[^\n]*?\([A-Z0-9]{10}\)/g

/** Gives back what hides these values in one line of text: whole, each of their lines, as JSON writes them, and as a SHA-256. The name on a certificate is always hidden. */
export function hider(values) {
  const known = values.filter((value) => value?.trim()), forms = known.flatMap((value) => [value, value.trim(), ...value.split(/[\r\n]+/).map((line) => line.trim())]).filter(Boolean)
  const all = new Set([...forms, ...forms.map((form) => JSON.stringify(form).slice(1, -1)), ...forms.map((form) => createHash('sha256').update(form).digest('hex'))])
  const long = [...all].filter((form) => form.length >= SHORTEST).sort((a, b) => b.length - a.length), short = [...all].filter((form) => form.length < SHORTEST)
  return (line) => (short.includes(line.trim()) ? line.replace(line.trim(), () => HIDDEN) : long.reduce((text, form) => text.replaceAll(form, () => HIDDEN), line).replace(SIGNER, (_, kind) => kind + HIDDEN))
}

/** Passes text on line by line, so that a value that arrives in pieces is whole when it is looked for. Gives back what passes on a last line without an end. */
function filter(from, to, hide) {
  let rest = ''
  from.setEncoding('utf8')
  from.on('data', (text) => {
    const lines = (rest + text).split('\n'); rest = lines.pop()
    if (lines.length) to.write(lines.map((line) => `${hide(line)}\n`).join(''))
  })
  return () => { if (rest) to.write(hide(rest)) }
}

/**
 * Runs a program of which nobody sees these values, and gives back how it ended. It is a process of its own because the programs
 * that it starts can write to the terminal without asking, and so can Node when it ends with an error.
 *
 * Nothing of it goes on after this: a build that somebody stopped must not sign or upload. Who stops this process stops the program and
 * its helpers too, and what is left of them after `patience` (in milliseconds) is ended the hard way.
 */
export const runHidden = (program, args, { env, values, out = process.stdout, err = process.stderr, patience = 5_000 }) => new Promise((done, fail) => {
  // In a group of its own, one signal reaches the helpers as well. Windows has neither groups nor such signals.
  const hasGroups = process.platform !== 'win32', child = spawn(program, args, { env, stdio: ['ignore', 'pipe', 'pipe'], detached: hasGroups }), hide = hider(values)
  const lastLines = [filter(child.stdout, out, hide), filter(child.stderr, err, hide)]
  let stopped = 0, isCut = false, timer
  const reach = (signal) => { try { if (hasGroups) process.kill(-child.pid, signal); else child.kill(signal) } catch { /* Nobody is left. */ } }
  const endSoon = () => { clearTimeout(timer); timer = setTimeout(() => { isCut = true; reach('SIGKILL'); child.stdout.destroy(); child.stderr.destroy() }, patience) }
  const stop = (signal) => { if (!stopped) endSoon(); stopped = 128 + constants.signals[signal]; reach(signal) }, signals = ['SIGINT', 'SIGTERM', 'SIGHUP']
  const leave = () => { clearTimeout(timer); for (const signal of signals) process.off(signal, stop) }
  for (const signal of signals) process.on(signal, stop)
  child.on('error', (error) => { leave(); fail(error) })
  child.on('exit', endSoon) // A helper may still hold on to the output.
  child.on('close', (code) => {
    leave(); if (child.pid) reach('SIGKILL')
    // When it was cut off, the last line may end in the middle of a value.
    if (!stopped && !isCut && code !== null) for (const pass of lastLines) pass()
    done(stopped || (code ?? 1))
  })
})

/**
 * Runs `main` of a module in that way. It ends with what `main` gives back, and with 1 when that never came or something failed after it.
 * This is said at the very end, because electron-builder loads something (async-exit-hook) that ends every program with 0, whatever was said before.
 */
export const runMain = (url, line, how) => runHidden(process.execPath, ['--input-type=module', '-e', `
  let code = 1
  process.on('exit', (given) => { process.exitCode = given || code ? 1 : 0 })
  const { main } = await import(${JSON.stringify(url)})
  await main(${JSON.stringify(line)}).then((end) => { code = end }, (error) => { console.error(error.message) })`], how)

/** With a value to hide, no variable may make a tool show whole commands: DEBUG does that in electron-builder, and NODE_DEBUG in Node. */
export const withoutDebug = (env, values) => Object.fromEntries(Object.entries(env).filter(([name]) => !values.some((value) => value?.trim()) || !/(^|_)DEBUG(_|$)/i.test(name)))
