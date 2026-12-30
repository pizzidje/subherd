import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { filesOf } from '../../../scripts/project-files.mjs'
import { NAME } from '../../addon/setup.mjs'
import * as brand from '../src/brand.js'
import { defaultDataDir } from '../src/index.js'

const { APP_ID, APP_NAME, HOME_VARIABLE } = brand
const root = join(import.meta.dirname, '../../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const json = (path: string) => JSON.parse(read(path))

afterEach(() => { vi.unstubAllEnvs() })

test('the app is called Subherd', () => { expect([APP_ID, APP_NAME, HOME_VARIABLE]).toEqual(['subherd', 'Subherd', 'SUBHERD_HOME']) })

test('its data is in .subherd in the home folder, or where the user says', () => {
  vi.stubEnv('SUBHERD_HOME', undefined); expect(defaultDataDir()).toBe(join(homedir(), '.subherd'))
  vi.stubEnv('SUBHERD_HOME', resolve('/x')); expect(defaultDataDir()).toBe(resolve('/x'))
})

// The rest repeats the name where nothing can read it from brand.ts.

test('every package has the name', () => {
  const names = Object.fromEntries(filesOf(root).filter((f) => /^(packages\/[^/]+\/)?package\.json$/.test(f)).map((f) => [f.split('/').at(-2) ?? '', json(f).name]))
  expect(names).toEqual({ '': `${APP_ID}-workspace`, vscode: APP_ID, ...Object.fromEntries(['addon', 'desktop', 'engine', 'host', 'terminal', 'ui'].map((p) => [p, `@${APP_ID}/${p}`])) })
})

test('the add-on has the name under which the app installs, removes and calls it', () => {
  const { name, plugins } = json('packages/addon/.claude-plugin/marketplace.json')
  expect([name, plugins.map((p: { name: string }) => p.name), json('packages/addon/.claude-plugin/plugin.json').name, NAME]).toEqual([APP_ID, [APP_ID], APP_ID, APP_ID])
  expect(read('packages/addon/skills/open/SKILL.md')).toMatch(new RegExp(`^---\nname: open\ndescription: .*\\b${APP_NAME}\\b`))
})

test('new versions appear on the releases page of the public repository, and every manifest that people see names that repository', () => {
  expect([brand.REPOSITORY, brand.RELEASES]).toEqual(['https://github.com/pizzidje/subherd', 'https://github.com/pizzidje/subherd/releases'])
  const extension = json('packages/vscode/package.json'), terminal = json('packages/terminal/package.json')
  expect(extension).toMatchObject({ repository: { type: 'git', url: `${brand.REPOSITORY}.git` }, homepage: `${brand.REPOSITORY}#readme`, bugs: { url: `${brand.REPOSITORY}/issues` } })
  // npm writes it this way, and would say so when it is published otherwise.
  expect(terminal).toMatchObject({ repository: { type: 'git', url: `git+${brand.REPOSITORY}.git` }, homepage: `${brand.REPOSITORY}#readme` })
})

test('the manifests that people see name their author by the public name alone', () => {
  for (const path of ['packages/vscode/package.json', 'packages/terminal/package.json']) expect(json(path).author, path).toEqual({ name: 'Diego' })
})

test('the extension has the name in all that VS Code shows and calls, except for the title of the list', () => {
  const { publisher, displayName, activationEvents, contributes } = json('packages/vscode/package.json')
  expect([publisher, displayName, activationEvents]).toEqual([APP_ID, APP_NAME, [`onWebviewPanel:${APP_ID}.tab`]])
  expect(contributes.commands.map((c: { command: string; category: string }) => [c.command, c.category])).toEqual([[`${APP_ID}.open`, APP_NAME]])
  expect(contributes.viewsContainers.activitybar).toMatchObject([{ id: APP_ID, title: 'Subagents' }]); expect(contributes.views).toMatchObject({ [APP_ID]: [{ id: `${APP_ID}.list`, name: 'Subagents' }] })
})

test('every environment variable that is named anywhere is one that the app reads', () => {
  const known = Object.entries(brand).filter(([key]) => key.endsWith('_VARIABLE')).map(([, name]) => name)
  const named = filesOf(root).flatMap((f) => read(f).match(new RegExp(`\\b${APP_ID.toUpperCase()}_\\w+`, 'g')) ?? [])
  expect(new Set(named)).toEqual(new Set(known))
})

test('scripts and documents call the command of VS Code by its name', () => {
  const said = filesOf(root).flatMap((f) => read(f).match(/\w+(?=: Open Dashboard)/g) ?? [])
  expect(new Set(said)).toEqual(new Set([APP_NAME]))
})

test('the measuring scripts take the names from brand.ts', () => {
  const scripts = filesOf(root).filter((f) => /^scripts\/measure-.*\.mjs$/.test(f)); expect(scripts.length).toBeGreaterThan(3)
  for (const file of scripts) expect(read(file), file).not.toMatch(new RegExp(APP_ID, 'i'))
})

/** Every name that a document gives to the app where somebody would type it or look for it. */
const SAID: [RegExp, string][] = [
  [/npm (?:install|i|uninstall|update|rm) (?:-g|--global) ([^\s`"'|)@]+)/g, APP_ID], [/npx (?:-\S+ +)*(?!-)([^\s`"'|)@]+)(?:@[\w.-]+)?(?= addon| --|`|$)/gm, APP_ID],
  [/claude plugin (?:install|uninstall|enable|disable|update) ([^\s`"'|)]+)/g, `${APP_ID}@${APP_ID}`], [/claude plugin marketplace remove ([^\s`"'|)]+)/g, APP_ID],
  [/claude plugin marketplace add ([\w.-]+\/[\w.-]+)/g, brand.REPOSITORY.replace('https://github.com/', '')], [/https:\/\/github\.com\/(?!pizzidje\/)[\w.-]+\/(subherd)/gi, 'never under another account'],
  [/(?:~|\$HOME|%USERPROFILE%)[\\/]\.(?!claude\b|npm|vscode|config\b|local\b|zshrc|bashrc)([\w-]+)/g, APP_ID], [/\b([\w-]+?)-(?:\d[\w.]*|<version>)\.vsix\b/g, APP_ID],
  [/\/([\w-]+):open\b/g, APP_ID], [/([\w-]+)\.app\b(?!\.)/g, APP_NAME],
]
const wrongNames = (text: string) => SAID.flatMap(([pattern, right]) => [...text.matchAll(pattern)].filter(([, name]) => name !== right).map(([whole]) => whole))
test('commands and paths in the documents have the names of brand.ts', () => {
  const documents = filesOf(root).filter((f) => f.endsWith('.md') && f !== 'THIRD-PARTY.md'); expect(documents.length).toBeGreaterThan(4)
  expect(documents.flatMap((f) => wrongNames(read(f)).map((said) => `${f}: ${said}`))).toEqual([])
})
test('a wrong name in a command or path is seen', () => {
  for (const wrong of ['npm install -g subheard', 'npx subheard addon', 'npx --no -- subheard addon', 'npx --yes subheard', 'claude plugin install subherd@other', 'claude plugin marketplace remove herd', 'claude plugin marketplace add somebody/subherd', '~/.subheard/settings.json', '%USERPROFILE%\\.herd', 'herd-0.1.0.vsix', '/herd:open', 'Herd.app', 'https://github.com/somebody/subherd']) expect(wrongNames(`Type \`${wrong}\`.`), wrong).toHaveLength(1)
  for (const right of ['npm install -g subherd', 'npx subherd addon', 'npx --no -- subherd addon', 'npx --no -- ovsx unpublish subherd.subherd', 'claude plugin install subherd@subherd', 'claude plugin marketplace add pizzidje/subherd', '~/.subherd/settings.json', '~/.claude/projects', 'subherd-0.1.0.vsix', '/subherd:open', 'Subherd.app']) expect(wrongNames(`Type \`${right}\`.`), right).toEqual([])
})
