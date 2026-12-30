import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { escapePercent, forPowerShell, forSh, WAIT } from '../src/shell-words.js'
import { isWindows, ODD, type, typeInPowerShell } from './fake-command.js'

let dir: string
beforeEach(() => { dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'words-'))) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test.skipIf(isWindows)('sh reads one word, whatever is in it', async () => { for (const text of [ODD, "it's", '$(exit 1) `x` "a" \\ * ; & é']) expect((await type(`printf %s ${forSh(text)}`, dir)).out).toBe(text) })
test('a percent sign in a script of cmd starts no variable', () => { expect(escapePercent('C:\\100% & %PATH%')).toBe('C:\\100%% & %%PATH%%') })

/** What a line for Windows does with a path, worked out without Windows: first the shell it is typed in, then the PowerShell that this starts. */
const typedOnWindows = (path: string) => {
  const parts = forPowerShell(path)
  // Between double quotes, `cmd` reads percent signs, and PowerShell dollars, backticks and every kind of double quote.
  expect(parts).not.toMatch(/["%$`\u201C-\u201E]/)
  // PowerShell takes curly single quotes for straight ones.
  expect(parts).not.toMatch(/[\u2018-\u201B]/); expect(parts).toMatch(/^'(?:[^']|'')*'(?:\+(?:\[char\]\d+|'(?:[^']|'')*'))*$/)
  return [...parts.matchAll(/\[char\](\d+)|'((?:[^']|'')*)'/g)].map(([, code, text]) => (code ? String.fromCharCode(Number(code)) : text!.replaceAll("''", "'"))).join('')
}
test.each(['C:\\Users\\Ann\\a1.cmd', 'C:\\José $HOME & Co\\a1.cmd', "C:\\it's 100% & %PATH% (x) ^ `n ! ; é\\a1.cmd", 'C:\\Ann\u2019s \u201Cbest\u201D \u201Eone\u201A\u2018\u201B\\a1.cmd', '\\\\localhost\\c$\\données\\a1.cmd', 'C:\\$\u2019%\\\u{1F41D}\\a1.cmd'])('a line for Windows names %s in a way that both of its shells read alike', (path) => { expect(typedOnWindows(path)).toBe(path) })
test('an ordinary path in such a line can still be read', () => { expect(forPowerShell('C:\\Users\\Ann\\a1.cmd')).toBe("'C:\\Users\\Ann\\a1.cmd'") })
test.runIf(isWindows)('typed in PowerShell or in cmd, such a line keeps every sign that each of them reads', async () => {
  const path = 'C:\\José $HOME & Co\\it\u2019s 100% (x)', line = `powershell -NoProfile -Command "[Console]::Write([string]::Join(' ', [int[]][char[]](${forPowerShell(path)})))"`
  for (const [name, shell] of [['PowerShell', typeInPowerShell], ['cmd', type]] as const) { const { code, out } = await shell(line, dir); expect(code, name).toBe(0); expect(String.fromCharCode(...out.trim().split(' ').map(Number)), name).toBe(path) }
}, 60_000)

/** Fails as a script for a new window does. */
const FAILS = `echo 'It did not start.'\n${WAIT}\nexit 1\n`
/** Runs the script in a real terminal, presses Enter when it asks, and then types a line that only the next command should get. */
const inTerminal = async () => {
  const session = join(dir, 'session.sh'), script = join(dir, 'a1.sh'); writeFileSync(script, FAILS); writeFileSync(session, `sh ${forSh(script)}\necho "code $?"\nread -r next\necho "next is $next"\n`)
  const program = process.platform === 'darwin' ? `script -q /dev/null sh '${session}'` : `script -qec "sh '${session}'" /dev/null`
  const answers: [string, string][] = [['Press Enter to close', '\n'], ['code 1', 'second\n']]; let seen = ''
  const { out } = await type(`cat | ${program}`, dir, ({ stdin, stdout }) => stdout!.on('data', (text) => {
    seen += text; for (const [i, [after, typed]] of [...answers.entries()].reverse()) if (seen.includes(after)) { stdin!.write(typed); answers.splice(i, 1) }
    if (seen.includes('next is')) stdin!.end()
  }))
  return out
}
test.skipIf(isWindows)('in a terminal it waits for Enter, so the reason can be read before the window closes', async () => { const out = await inTerminal(); for (const part of ['It did not start.', 'Press Enter to close', 'code 1', 'next is second']) expect(out).toContain(part) }, 20_000)
test.skipIf(isWindows)('it does not ask for Enter where nobody can press it', async () => { const { code, out } = await type(FAILS, dir); expect(code).toBe(1); expect(out).toBe('It did not start.\n') })
