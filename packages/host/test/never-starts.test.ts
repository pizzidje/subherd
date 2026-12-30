// The app reads what Claude Code wrote. It never starts Claude Code, which would use the user's tokens: no source and no built file
// names its command, apart from the lines for the add-on, which the screens and `addon` only show to be typed.
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { filesOf } from '../../../scripts/project-files.mjs'
import { buildPlugin } from '../../addon/build.mjs'
import { buildDesktop } from '../../desktop/build.mjs'
import { buildApp } from '../../terminal/build.mjs'
import { buildExtension } from '../../vscode/build.mjs'

const root = join(import.meta.dirname, '../../..'), scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'never-starts-')))
const built = { desktop: buildDesktop, vscode: buildExtension, terminal: buildApp, plugin: (out: string) => buildPlugin({ out }) }, before = process.env.NODE_ENV
beforeAll(async () => { for (const [name, build] of Object.entries(built)) await build(join(scratch, name)) }, 120_000)
afterAll(() => { process.env.NODE_ENV = before; rmSync(scratch, { recursive: true, force: true, maxRetries: 10 }) })

/**
 * The command as a word of its own, also at the end of a path, but not a folder or a part of another name. A line break or a quote may be
 * written out before or behind it, as in a string or in JSON. What follows is only looked at, so a second command behind it is found too.
 */
const COMMAND = /(?:(?<![\w.@-])|(?<=(?<!\\)\\[nrt]))claude(?:\.(?:cmd|exe|ps1|bat))?(?![\w/:-]|\\(?![nrt"'`]))(?=(.{0,40}))/g
/** What npm has of Claude Code, and whatever else talks to a model. */
const PACKAGE = /@anthropic-ai\/[\w-]+/g
/** Only installs, updates or removes the add-on, and none of them talks to a model. */
const FOR_THE_ADDON = /^ plugin (?:marketplace (?:add|remove)|install|uninstall|update|enable) /
const starts = (text: string) => [...[...text.matchAll(COMMAND)].filter(([, after]) => !FOR_THE_ADDON.test(after!)).map(([said, after]) => said + after), ...(text.match(PACKAGE) ?? [])]
/** Maps hold the sources again, and pages for people may name any command. A skill is no such page: Claude Code runs what it says. */
const isCode = (path: string) => /\.(?:[cm]?[jt]sx?|json|html|css)$|^SKILL\.md$/.test(path)

test('no source starts Claude Code', () => {
  const sources = filesOf(root).filter((f) => /^packages\/[^/]+\/src\//.test(f)); expect(sources.length).toBeGreaterThan(80)
  expect(sources.flatMap((f) => starts(readFileSync(join(root, f), 'utf8')).map((said) => `${f}: ${said}`))).toEqual([])
})
test.each(Object.keys(built))('nothing that is built for %s starts Claude Code', (name) => {
  const files = readdirSync(join(scratch, name), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && isCode(e.name)).map((e) => join(e.parentPath, e.name)); expect(files.length).toBeGreaterThan(5)
  expect(files.flatMap((f) => starts(readFileSync(f, 'utf8')).map((said) => `${f.slice(scratch.length + 1)}: ${said}`))).toEqual([])
  // Claude Code runs what stands in the command of the add-on.
  expect(files.filter((f) => /[\\/]skills[\\/]open[\\/]SKILL\.md$/.test(f))).toHaveLength(1)
  // The lines that are allowed are really there, so this looks in the right place.
  expect(files.some((f) => readFileSync(f, 'utf8').includes('claude plugin install '))).toBe(true)
})
test('a line that starts it is seen, whatever it is called there', () => {
  for (const line of ["claude plugin install a@b && claude -p 'hi'", 'claude plugin uninstall a; claude --print x', "spawn('/usr/local/bin/claude', ['-p'])", "home + '/.claude/local/claude'", '`${home}/.local/bin/claude`',
    'npx @anthropic-ai/claude-code -p', "import('@anthropic-ai/claude-agent-sdk')", 'C:\\Users\\Ann\\bin\\claude.exe', 'C:\\npm\\claude.cmd -p', "spawn('C:\\\\npm\\\\claude.cmd')",
    "'#!/bin/sh\\nclaude -p'", "sendText('claude\\n')", '"command": "\\"claude\\" -p"',
    "spawn('claude', ['-p'])", 'spawn("claude.exe")', 'exec claude --restricted "/subherd:open"', 'claude -p "hello"', 'claude', '`claude --help`', 'where claude >nul', 'call claude.cmd --print', 'claude plugin eval x', 'command -v claude >/dev/null']) expect(starts(line), line).toHaveLength(1)
  for (const line of ['claude plugin install subherd@subherd', 'claude plugin marketplace add \'/x\' && claude plugin install a@b', '~/.claude/projects', "join(home, '.claude')", 'Claude Code', 'claude-opus-5', 'CLAUDE_CONFIG_DIR', "join(home, '/.claude/plugins')", 'D:\\work\\claude\\x']) expect(starts(line), line).toEqual([])
})
