// What a stranger reads: links lead somewhere, nothing private is named, and what people type is what the code says.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { load } from 'js-yaml'
import { describe, expect, test } from 'vitest'
import { filesOf } from '../../../scripts/project-files.mjs'
import { notesFor } from '../../../scripts/release/notes.mjs'
import { isVersion } from '../../../scripts/release/project.mjs'
import { ENABLE_COMMAND, removeCommand, removeFromProject, UPDATE_COMMAND } from '../../host/src/addon.js'
import { APP_ID, APP_NAME, RELEASES, REPOSITORY } from '../src/brand.js'
import { ANNOUNCEMENT, FAILING_NOTE, REMINDER, stopReason } from '../src/note-text.js'
import { percent } from '../src/checklist.js'
import { FAILED_TIMES, PERIOD, REPEATED_TIMES, REREAD_TIMES, SAME_PROBLEM_RUNS, STUCK_AFTER } from '../src/thresholds.js'
import { AGENT_WROTE } from '../src/words.js'

const root = join(import.meta.dirname, '../../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n')
const json = (path: string) => JSON.parse(read(path))

/** As a reader sees it: without the signs for bold, and with the lines joined. */
const flat = (text: string) => text.replaceAll('**', '').replace(/\s+/g, ' ')
/** The part below a heading, up to the next heading of the same size or a bigger one. */
function partOf(page: string, heading: string): string {
  const size = /^#+/.exec(heading)![0].length, [, after] = `\n${read(page)}`.split(`\n${heading}\n`); expect(after, `${page}: ${heading}`).toBeDefined()
  return after!.split(new RegExp(`\\n#{1,${size}} `))[0]!
}
const inEnglish = (n: number) => n.toLocaleString('en-US')

/** Files and folders that no page may name, for a copy of the project that has some of its own. */
const own = join(root, 'scripts/only-here.mjs'), { unnamed: PRIVATE = [] } = (existsSync(own) ? await import(pathToFileURL(own).href) : {}) as { unnamed?: string[] }
/** For the maintainer, and with commands that nobody else types. */
const FOR_MAINTAINER = ['docs/releasing.md', 'scripts/installer/sources/README.md']
// The licences of others are their words. The public repository has a second copy of them in the built plugin.
const pages = filesOf(root).filter((f) => f.endsWith('.md') && !f.startsWith('.') && !f.endsWith('/SKILL.md') && !PRIVATE.includes(f) && !FOR_MAINTAINER.includes(f) && posix.basename(f) !== 'THIRD-PARTY.md')
const PLACE = `${REPOSITORY.replace('https://github.com/', '')}`

/** The page without its code, in which nothing is a link or a heading. */
const prose = (text: string) => text.replace(/^(`{3,})[^\n]*\n[\s\S]*?^\1$/gm, '').replace(/^(?: {4,}|\t).*$/gm, '').replace(/`[^`\n]+`/g, (code) => code.replace(/[[\]()#]/g, ' '))
/** Everything in the page that is set as code: the lines of its blocks, and the pieces in its sentences. */
function codeOf(text: string): { blocks: string[]; pieces: string[] } {
  const fenced = [...text.matchAll(/^(`{3,})[^\n]*\n([\s\S]*?)^\1$/gm)].flatMap((m) => m[2]!.split('\n')), rest = text.replace(/^(`{3,})[^\n]*\n[\s\S]*?^\1$/gm, '')
  const indented = [...rest.matchAll(/^(?: {4,}|\t)(.*)$/gm)].map((m) => m[1]!), pieces = [...rest.replace(/^(?: {4,}|\t).*$/gm, '').matchAll(/`([^`]+)`/g)].map((m) => m[1]!.replace(/\s+/g, ' '))
  const clean = (list: string[]) => list.map((c) => c.trim()).filter(Boolean)
  return { blocks: clean([...fenced, ...indented]), pieces: clean(pieces) }
}
const linksOf = (text: string) => [...prose(text).matchAll(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g)].map(([, image, words, target]) => ({ image: image === '!', words: words!, target: target! }))
/** The names that GitHub gives to the headings of a page. */
function anchorsOf(text: string): Set<string> {
  const found = new Set<string>(), times = new Map<string, number>()
  for (const [, heading] of text.replace(/^(`{3,})[^\n]*\n[\s\S]*?^\1$/gm, '').matchAll(/^#{1,6} +(.+?) *$/gm)) {
    const name = heading!.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-'), n = times.get(name) ?? 0
    times.set(name, n + 1); found.add(n ? `${name}-${n}` : name)
  }
  return found
}

const builder = json('packages/desktop/electron-builder.json')
const named = (system: 'mac' | 'win' | 'linux', arch: string, ext: string) => (builder[system].artifactName as string).replace('${productName}', builder.productName).replace('${version}', 'VERSION').replace('${arch}', arch).replace('${ext}', ext)
/** The names of the installers. A .deb calls Intel's 64 bits amd64. */
const INSTALLERS = { apple: named('mac', 'arm64', 'dmg'), intel: named('mac', 'x64', 'dmg'), windows: named('win', 'x64', 'exe'), linux: named('linux', 'amd64', 'deb') }

/** A test must not use the network. So whoever adds an address to a page opens it, and then adds it here. */
const ADDRESSES = [REPOSITORY, RELEASES, `${REPOSITORY}/issues`, `${REPOSITORY}/security`, 'https://cli.github.com', 'https://nodejs.org', 'https://open-vsx.org', 'https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally']
const unknownAddresses = (text: string) => [...text.matchAll(/https?:\/\/[^\s)`>"\]]+/g)].map(([url]) => url.replace(/[.,:;]+$/, '')).filter((url) => !ADDRESSES.includes(url))

/** Everything on the pages that deletes files. Whole lines: one more word in them could delete something else. */
const DELETES = [`rm -r ~/.${APP_ID}`, `Remove-Item -Recurse "$HOME\\.${APP_ID}"`, `defaults delete ${builder.appId}`, `rm -r "$(getconf DARWIN_USER_CACHE_DIR)${builder.appId}" "$(getconf DARWIN_USER_CACHE_DIR)${builder.appId}.helper"`]
/** Looks at the whole text, so nothing hides behind `sudo`, after `&&` or in a sentence. */
function wrongDeletes(text: string): string[] {
  const isRight = (line: string) => DELETES.includes(line.trim()), rest = text.split('\n').filter((line) => !(/^ {4}/.test(line) && isRight(line))).join('\n').replace(/`([^`\n]+)`/g, (all, code) => (isRight(code) ? '' : all))
  return [...rest.matchAll(/.*(?:\brm +[-~/."$*\w]|\brmdir\b|\b(?:ri|del|rd|erase) +(?:-\w+ +)*(?:[-/~"'%$*.\\]|\S*[\\/:.]\w)|\bRemove-Item\b|\bdefaults delete\b| -delete\b|\bgit clean\b).*/gi)].map(([line]) => line.trim())
}

/** What the pages may tell people to type, as whole lines. */
const COMMANDS = [
  `claude plugin marketplace add ${PLACE}`, `claude plugin install ${APP_ID}@${APP_ID}`, ...removeCommand('win32').split('\n'), removeFromProject('project'), removeFromProject('local'), UPDATE_COMMAND, ENABLE_COMMAND, 'claude plugin list',
  `npm install -g ${APP_ID}`, `npm install -g ${APP_ID}@latest`, `npm uninstall -g ${APP_ID}`, 'npm install', 'npm test',
  `code --install-extension ${json('packages/vscode/package.json').publisher}.${json('packages/vscode/package.json').name}`,
  `sudo apt install ./${INSTALLERS.linux}`, `sudo apt remove ${builder.deb.packageName}`, 'shasum -a 256 -c --ignore-missing SHA256SUMS', 'sha256sum -c --ignore-missing SHA256SUMS',
  `(Get-FileHash .\\${INSTALLERS.windows}).Hash -eq (Select-String windows-x64 .\\SHA256SUMS).Line.Split(' ')[0]`, `gh attestation verify ${INSTALLERS.apple} --repo ${PLACE} --source-ref refs/tags/vVERSION`,
  `git clone ${REPOSITORY}`, `cd ${APP_ID}`, APP_ID, builder.linux.executableName, `npx ${APP_ID}`, ...DELETES,
]
const PROGRAMS = /^(?:sudo|apt|apt-get|dpkg|snap|brew|winget|curl|wget|claude|npm|npx|node|code|gh|git|cd|sh|bash|powershell|shasum|sha256sum|Get-\w+|Select-\w+|\(Get-\w+|subherd[\w-]*) \S/
function isKnown(line: string): boolean {
  if (COMMANDS.includes(line)) return true
  const ours = new RegExp(`^(?:npx )?${APP_ID} (.+)$`).exec(line)?.[1]
  if (ours) return ['addon', 'addon --remove', 'notes', 'notes on', 'notes off', ...read('packages/terminal/src/cli.ts').match(/--[a-z][\w-]*/g)!.filter((o) => o !== '--remove')].includes(ours)
  const script = /^npm run (?:-s )?([\w:-]+)(?: -- [\w -]+)?$/.exec(line)?.[1], file = /^node ((?:scripts|packages)\/[\w./-]+)(?: [\w./<> -]+)?$/.exec(line)?.[1]
  return script !== undefined ? script in json('package.json').scripts : file !== undefined && (file.includes('/dist/') || existsSync(join(root, file)))
}
/** In a block every line is something to type, but for the lines that agents write. In a sentence it is what begins with a program. */
function wrongCommands(text: string): string[] {
  const { blocks, pieces } = codeOf(text)
  // Also where a sentence names the package without setting it as code.
  const names = [...text.matchAll(/\bnpx +(?:-\S+ +)*([\w@./-]*\w)|\bnpm (?:install|i|uninstall) (?:-g|--global) +([\w@./-]*\w)/g)].flatMap(([all, run, installed]) => ([APP_ID, `${APP_ID}@latest`].includes((run ?? installed)!) ? [] : [all]))
  return [...blocks.filter((l) => !l.startsWith('[[') && !isKnown(l)), ...pieces.filter((p) => PROGRAMS.test(p) && !isKnown(p)), ...names]
}

test('every page that a stranger looks for is there', () => {
  expect(pages).toEqual(expect.arrayContaining(['CHANGELOG.md', 'CONTRIBUTING.md', 'README.md', 'SECURITY.md', ...['accuracy', 'desktop', 'how-it-works', 'install', 'privacy', 'terminal', 'vscode'].map((p) => `docs/${p}.md`), ...['addon', 'terminal', 'vscode'].map((p) => `packages/${p}/README.md`)]))
})

describe.each(pages)('%s', (page) => {
  const text = read(page)

  test('its links lead to a file, and to a heading that is there', () => {
    const wrong = linksOf(text).flatMap(({ target }) => {
      if (/^https:\/\//.test(target)) return []
      const [path, anchor] = target.split('#') as [string, string?], file = path ? posix.join(posix.dirname(page), path) : page
      if (file.startsWith('..') || !existsSync(join(root, file))) return [`${target}: no such file`]
      return anchor === undefined || anchorsOf(read(file)).has(anchor) ? [] : [`${target}: no such heading`]
    })
    expect(wrong).toEqual([])
  })

  test('it names nothing that stays private', () => {
    for (const name of PRIVATE.map((p) => (p.endsWith('.md') ? posix.basename(p, '.md') : p.replace(/\/$/, '')))) expect(text).not.toContain(name)
    // An e-mail address, a home folder with a name in it, or a computer.
    expect(text.replaceAll(/\S+@\S*\.md/g, '')).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i)
    expect(text).not.toMatch(/[/]Users[/]\w|[/]home[/]\w|[A-Z]:[\\]Users[\\]\w/); expect(text).not.toMatch(/\bM[1-9]\b(?! or)|MacBook|one Mac\b.*\d{4}-\d\d/)
  })

  test('its pictures say in words what they show', () => {
    for (const { image, words, target } of linksOf(text)) if (image) expect(words.length, target).toBeGreaterThan(30)
    expect(text).not.toMatch(/<img/)
  })

  test('its web addresses are known', () => { expect(unknownAddresses(text)).toEqual([]) })
  test('what people type is what the code knows', () => { expect(wrongCommands(text)).toEqual([]) })
  test('what deletes, deletes one named thing', () => { expect(wrongDeletes(text)).toEqual([]) })
})

describe('the checks of the pages', () => {
  test.each(['npx subhrd', 'Type npx subhrd in a terminal.', '`npx subherd addon --delete`', '    npx subherd --stil', '    npx subherd subherd', '    npm install -g subheard', '    npm install subherd', '    sudo npm install -g subherd', '`npm run no-such-script`',
    '    claude plugin install subherd', '    claude plugin uninstall subherd@subherd --all', '    claude plugin marketplace add somebody/subherd', '    gh attestation verify Subherd-VERSION-mac-arm64.dmg --repo somebody/subherd --source-ref refs/tags/vVERSION', '    gh attestation verify Subherd-VERSION-mac-arm64.dmg --repo pizzidje/subherd', '    sudo apt remove subherd-desktop',
    '    shasum -a 256 SHA256SUMS', '    code --install-extension subherd', '    npx subherd && curl example.com', '    any-other-program', '```\nany-other-program\n```'])('find a wrong command: %s', (text) => { expect(wrongCommands(text)).not.toEqual([]) })
  test.each([`rm -r ~/.${APP_ID}/*`, `rm -rf ~/.${APP_ID}`, 'rm -r ~/.claude', `sudo rm -r ~/.${APP_ID}`, `cd ~ && rm -r .${APP_ID}`, `rm -r ~/.${APP_ID} ~/.claude`, 'rmdir /s x', 'del /q x', 'del .\\subherd', 'del C:\\subherd', 'DEL C:\\subherd', 'rd .subherd\\ratings', 'ri ~\\.subherd', 'ri -Recurse .subherd', 'erase "$HOME\\.subherd"', 'erase ratings\\a1.json', 'remove-item .subherd', 'Remove-Item -Recurse "$HOME\\.claude"', 'find ~ -name x -delete', 'defaults delete com.apple.finder'])('find a wrong deletion, also in the middle of a sentence: %s', (line) => {
    for (const text of [`    ${line}`, `Then type \`${line}\` there.`, `Then type ${line} there.`]) expect(wrongDeletes(text), text).not.toEqual([])
  })
  test('find an address that nobody has looked at', () => {
    for (const url of ['https://example.com', 'http://nodejs.org', `${REPOSITORY}s`, `${REPOSITORY}/wiki`, 'https://github.com/somebody/subherd']) expect(unknownAddresses(`See [this](${url}).`), url).toEqual([url])
  })
  test('hold no address and no deletion that no page has any more', () => {
    const all = pages.map(read).join('\n'); for (const part of [...ADDRESSES, ...DELETES]) expect(all).toContain(part)
  })
})

describe('the installers', () => {
  const all = Object.values(INSTALLERS)

  test('have the names that the page about installing gives them, and no page has another one', () => {
    for (const name of all) expect(read('docs/install.md')).toContain(name)
    for (const page of pages) for (const [name] of read(page).matchAll(/\bSubherd-[\w.-]+\.(?:dmg|exe|deb)\b/g)) expect(all, page).toContain(name)
  })

  test('can be checked on every system, and removed on every system', () => {
    const page = read('docs/install.md')
    for (const part of ['shasum -a 256 -c', 'Get-FileHash', 'sha256sum -c', `gh attestation verify ${all[0]} --repo ${PLACE}`, 'SHA256SUMS', RELEASES]) expect(page).toContain(part)
    for (const part of [`sudo apt remove ${builder.deb.packageName}`, `npm uninstall -g ${APP_ID}`, ...removeCommand('win32').split('\n'), `rm -r ~/.${APP_ID}`, `Remove-Item -Recurse "$HOME\\.${APP_ID}"`, `~/Library/Preferences/${builder.appId}.plist`]) expect(page).toContain(part)
  })

  test('are said to come from GitHub only where that is checked, and the ones that nobody signed get that check too', () => {
    const page = read('docs/install.md'), [sums, origin] = partOf('docs/install.md', '## Check a download').split('**Where it was built:**') as [string, string]
    expect(flat(sums)).not.toMatch(/built on GitHub|public code/); expect(flat(origin)).toContain('built on GitHub from the public code'); expect(flat(origin)).toContain('Do it for the files for Windows and Linux'); expect(page.split('gh attestation verify')).toHaveLength(2)
    for (const system of ['Windows', 'Linux']) expect(partOf('docs/install.md', `### On ${system}`).match(/^1\. .*$/m)![0], system).toContain('both checks')
  })
  test('that nobody signed are checked before they are opened, and the check is the first step', () => {
    const page = read('docs/install.md'), part = (name: string) => page.split(`\n### On ${name}\n`)[1]!.split(/\n###? /)[0]!
    for (const [name, opens] of [['Windows', 'open the `.exe` file'], ['Linux', `sudo apt install ./${INSTALLERS.linux}`]] as const) {
      const steps = part(name), [first] = steps.match(/^1\. .*$/m)!
      expect(first, name).toMatch(/Check the download.*isn't signed.*\(#check-a-download\)/); expect(first, name).not.toContain(opens)
      expect(steps.indexOf(opens), name).toBeGreaterThan(steps.indexOf(first))
      expect(steps.slice(0, steps.indexOf(first)), name).not.toMatch(/install|open the/i)
    }
    expect(part('a Mac')).toContain('(#check-a-download)')
  })

  test('a check has one answer to look for, and the page says what another one means and what to do', () => {
    const page = read('docs/install.md').split('\n## Check a download\n')[1]!.split('\n## ')[0]!, failed = page.split('\n**If you see anything else:**')[1]!
    for (const answer of ['`OK`', '`True`']) expect(page).toContain(answer)
    for (const words of ["don't open the file", '`no file was verified`', '`No such file`', 'a red message on Windows, also with `False` below it', '`FAILED`', '`False`', '(1).dmg', 'Delete', 'download', 'second time', `${REPOSITORY}/issues`]) expect(failed).toContain(words)
  })

  test('the add-on is removed before the folder that it may come from', () => {
    const page = read('docs/install.md').split('\n## Remove')[1]!
    expect(page.indexOf(removeCommand('win32').split('\n')[0]!)).toBeGreaterThan(-1)
    expect(page.indexOf(removeCommand('win32').split('\n')[0]!)).toBeLessThan(page.indexOf(`rm -r ~/.${APP_ID}`))
  })
})

test('the first page says early what costs tokens, what nobody tried, and that it is unofficial', () => {
  const page = read('README.md'), headings = [...page.matchAll(/^## (.+)$/gm)].map((m) => m[1]!)
  expect(page.split('\n## ')[0]!.replace(/\s+/g, ' ')).toMatch(/unofficial.*not made or endorsed by Anthropic/i)
  expect(headings.slice(0, 4)).toEqual(expect.arrayContaining(['What costs Claude tokens', 'What nobody has tried yet']))
  const costs = flat(partOf('README.md', '## What costs Claude tokens'))
  for (const part of ['Watching costs nothing', 'one more turn of the session', `/${APP_ID}:open`, 'They never start Claude Code, make no network requests and need no API key', 'no login and asks for no API key', "your subscription's limits", 'the API key that you set up in Claude Code', 'Only the note was measured well enough to use', 'Other models may count differently']) expect(costs).toContain(part)
  for (const part of ['Windows', 'Linux', 'Intel', 'SSH', 'WSL', 'containers']) expect(page.split('\n## What nobody has tried yet\n')[1]!.split('\n## ')[0]).toContain(part)
})

/** The paragraphs of a page that are quotes, without the signs for that. */
const quotesIn = (text: string) => text.split(/\n{2,}/).filter((p) => p.startsWith('> ')).map((p) => p.replace(/^> ?/gm, '').replace(/\s+/g, ' ').trim())
const CHECKLIST: string = json('packages/addon/hooks/checklist.json').hookSpecificOutput.additionalContext

test('what every subagent is told about its steps stands word for word on the page', () => {
  expect(quotesIn(partOf('docs/how-it-works.md', '### What every subagent is told'))).toEqual([CHECKLIST.replace(/\s+/g, ' ')])
  expect(read('docs/privacy.md')).toContain('](how-it-works.md#what-every-subagent-is-told)')
})

describe('the help for agents', () => {
  const part = () => partOf('docs/how-it-works.md', '## Help for an agent in trouble')

  test('stands word for word on the page, and nothing else is quoted there', () => {
    expect(quotesIn(part())).toEqual([ANNOUNCEMENT, FAILING_NOTE, REMINDER])
  })
  test('comes as often as the page says', () => {
    const said = flat(part()), WORDS = ['none', 'one', 'two', 'three', 'four', 'five'], days = PERIOD / 86_400_000
    for (const words of [`has failed ${WORDS[FAILED_TIMES]} times`, `${WORDS[SAME_PROBLEM_RUNS]} or more of its runs in the last ${days} days`, 'At most one note in a run', 'Only subagents', 'In doubt there is no note']) expect(said).toContain(words)
    expect(flat(read('docs/privacy.md'))).toContain(`older than ${days} days`)
  })
  test('needs Node, as every page says that describes it, and the app beside the switch', () => {
    const { engines } = json('package.json'), [version] = /\d+\.\d+/.exec(engines.node)!, needs = `Node ${version} or later`
    for (const page of ['README.md', 'docs/how-it-works.md', 'docs/install.md', 'docs/desktop.md', 'docs/vscode.md', ...['addon', 'terminal', 'vscode'].map((p) => `packages/${p}/README.md`)]) expect(flat(read(page)).replaceAll('[Node](https://nodejs.org)', 'Node'), page).toContain(needs)
    expect(flat(partOf('README.md', '### Help for an agent in trouble'))).toContain('nothing tells you'); expect(read('packages/ui/src/Settings.tsx')).toContain(`It needs the plugin, and ${needs}.`)
  })
  test('reads as much of a log as the page about privacy says', () => {
    const [, size] = /MOST_READ = (\d+) \* 1024 \* 1024/.exec(read('packages/engine/src/note-hook.ts'))!, page = flat(partOf('docs/privacy.md', '## What it reads'))
    for (const words of [`the last ${size} MB of that subagent's log`, 'its error message', 'also in your main session']) expect(page).toContain(words)
  })
  test('has names on the screen that the page gives, and no page forgets that a lesson can name something', () => {
    for (const [name, files] of [['Instructions', ['ui/src/Feedback.tsx', 'terminal/src/feedback.ts']], ['What would have helped', ['ui/src/Details.tsx', 'terminal/src/details.ts']], ['Lessons', ['ui/src/Feedback.tsx']]] as const) { expect(part()).toContain(`"${name}"`); for (const file of files) expect(read(`packages/${file}`), file).toContain(name) }
    for (const page of ['README.md', 'docs/privacy.md', 'packages/terminal/README.md', 'packages/vscode/README.md']) expect(flat(read(page)), page).toContain('can name a file or a command')
  })
  test("is the agent's word on every page, and nothing to take over as it is", () => {
    expect(flat(part())).toContain(AGENT_WROTE); expect(flat(part())).toContain("write it in your own words into the agent's instructions or the task you give it"); expect(read('packages/engine/src/feedback.ts')).toContain("write it in your own words into the agent's instructions or the task you give it")
    for (const page of pages) expect(flat(read(page)), page).not.toMatch(/put it in the agent's instructions/); expect(flat(partOf('README.md', '### Help for an agent in trouble'))).toContain('check it before you act on it')
  })
  test('can be switched off in both ways, and every page that says so names what is in the app', () => {
    expect(read('packages/ui/src/Settings.tsx')).toContain('Help agents while they work'); expect(read('packages/terminal/src/cli.ts')).toContain('notes off')
    for (const page of ['README.md', 'docs/how-it-works.md', 'docs/privacy.md', 'docs/install.md', 'docs/desktop.md', 'packages/addon/README.md', 'packages/vscode/README.md']) for (const way of ['"Help agents while they work"', `${APP_ID} notes off`]) expect(flat(read(page)), page).toContain(way)
    for (const page of ['docs/terminal.md', 'packages/terminal/README.md']) for (const command of ['notes', 'notes on', 'notes off']) expect(read(page), page).toContain(`\`${APP_ID} ${command}\``)
  })
})

test('the rules of the feedback have the numbers of the app', () => {
  const rules = partOf('docs/how-it-works.md', '## Where the feedback comes from')
  for (const words of [`the same command failed ${FAILED_TIMES} times`, `the same call was made ${REPEATED_TIMES} times`, `the same file was read ${REREAD_TIMES} times`, `nothing has happened for ${STUCK_AFTER / 60_000} minutes`, `the same problem in ${SAME_PROBLEM_RUNS} runs of the last ${PERIOD / 86_400_000} days`]) expect(rules).toContain(words)
})

test('the page about privacy lists everything that the app puts into its folder', () => {
  const names = filesOf(root).filter((f) => /^packages\/\w+\/src\/.*\.ts$/.test(f)).flatMap((f) => [...read(f).matchAll(/\bjoin\((?:this\.)?dataDir, '([\w.-]+)'\)/g)].map(([, name]) => name!)).filter((name) => !name.endsWith('.lock'))
  const listed = [...partOf('docs/privacy.md', '## What it stores').matchAll(/^\| `([^`]+)` \|/gm)].map(([, name]) => name!)
  expect(names).toEqual(expect.arrayContaining(['notes', 'open', 'addon'])); expect(listed.sort()).toEqual([...new Set(names)].sort())
  // At the start each folder among them is looked at, because it could be a link into Claude Code's.
  expect(read('packages/engine/src/data-folder.ts')).toContain(`OURS = [${listed.filter((name) => !name.includes('.')).map((name) => `'${name}'`).join(', ')}]`)
})
test('the page about privacy says what a summary holds, and how large a file may be', () => {
  const page = flat(read('docs/privacy.md')), row = /\| `summaries` \|.*/.exec(read('docs/privacy.md'))![0], [, most] = /LARGEST = (\d+) \* 1024 \* 1024/.exec(read('packages/engine/src/files.ts'))!
  for (const words of ['the kinds of problems', 'the IDs of the calls', 'each follow-up also the agent, status, duration, tokens', 'whether it had a list of steps']) expect(row).toContain(words)
  expect(page).toContain(`any of these files over ${most} MB`)
})

test('what macOS keeps for the desktop app beside the data folder is said, and how to remove it', () => {
  const stores = flat(partOf('docs/privacy.md', '## What it stores')), left = flat(partOf('docs/install.md', '### 4. What is still there')), ID: string = builder.appId
  for (const part of [`~/Library/Preferences/${ID}.plist`, 'caches of its graphics system, Metal', 'about 2 MB', '](install.md#4-what-is-still-there)']) expect(stores).toContain(part)
  for (const part of [`defaults delete ${ID}`, `rm -r "$(getconf DARWIN_USER_CACHE_DIR)${ID}" "$(getconf DARWIN_USER_CACHE_DIR)${ID}.helper"`, 'nobody has looked yet what the system itself keeps']) expect(left).toContain(part)
  for (const page of pages) expect(flat(read(page)), page).not.toMatch(/\beverything is in the folder\b/i)
})

test('no page speaks of a review by Claude, or says that the app starts Claude Code', () => {
  for (const page of [...pages, 'packages/addon/.claude-plugin/plugin.json', 'packages/addon/.claude-plugin/marketplace.json']) {
    expect(read(page), page).not.toMatch(/\breviews?\b/i); expect(flat(read(page)), page).not.toMatch(/\b(?:app|dashboard|Subherd|it) (?:then )?starts (?:your (?:own )?)?Claude Code\b/i)
  }
})

describe('the pictures', () => {
  const pictures = readdirSync(join(root, 'docs/pictures')).filter((f) => f !== '.DS_Store')
  test.each(pictures)('%s is small and holds nothing but the picture', (name) => {
    const bytes = readFileSync(join(root, 'docs/pictures', name)), chunks = new Set<string>()
    expect(bytes.toString('latin1', 1, 4)).toBe('PNG'); expect(bytes.length).toBeLessThanOrEqual(400_000)
    for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) chunks.add(bytes.toString('latin1', at + 4, at + 8))
    // A picture of colour type 3 has a table of its colours, and can't be drawn without it.
    expect([...chunks].sort()).toEqual(['IDAT', 'IEND', 'IHDR', ...(bytes[25] === 3 ? ['PLTE'] : [])])
  })
  test('are all shown on some page', () => {
    const shown = new Set(pages.flatMap((page) => linksOf(read(page)).filter((l) => l.image).map((l) => posix.join(posix.dirname(page), l.target))))
    expect([...shown].sort()).toEqual(pictures.map((p) => `docs/pictures/${p}`).sort())
  })
})

test('the made-up agents of the previews have percentages that a list of 2 to 8 steps can give', () => {
  const possible = new Set([2, 3, 4, 5, 6, 7, 8].flatMap((n) => Array.from({ length: n }, (_, done) => percent({ steps: Array<string>(n).fill('x'), current: done + 1, revised: false }))))
  for (const file of ['packages/ui/preview/preview.tsx', 'packages/terminal/preview.ts']) {
    const agents = [...read(file).matchAll(/\bagent\((?:'[^']*', )+(\d+), \d.*$/gm)]; expect(agents.length, file).toBeGreaterThan(10)
    // Only a finished run has 100.
    for (const [line, progress] of agents) if (line.includes("over('finished'")) expect(progress, line).toBe('100'); else expect(possible, line).toContain(Number(progress))
  }
})

test('whoever reports a fault gets the form, with its warning, and no empty page', () => { expect(load(read('.github/ISSUE_TEMPLATE/config.yml'))).toEqual({ blank_issues_enabled: false }) })

describe('what the plugin costs', () => {
  /** "Request" is a message to an agent on our pages, and "run" is all that an agent does. Neither may stand here. */
  const EACH_TIME = 'about 250 more each time a subagent calls Claude, which is about once per tool call.'
  const SENTENCE = `It costs tokens in every project: ${EACH_TIME} Most are read from the cache. The steps that it writes come on top.`
  const EXAMPLE = 'With 50 calls that makes about 12,500 to 17,500 tokens', CALCULATED = 'This is calculated, not measured.'
  /** Every place that gives these numbers. Whoever measures them has to change all of these, and the ones in ELSEWHERE. */
  const SAYS: Record<string, string[]> = {
    'README.md': ['the plugin adds about 250 tokens of its own sentences', 'a run with 50 calls uses about 12,500 to 17,500 tokens more'], 'packages/addon/.claude-plugin/plugin.json': [`Costs tokens: by calculation ${EACH_TIME}`],
    ...Object.fromEntries(['addon', 'terminal', 'vscode'].map((p) => [`packages/${p}/README.md`, [`${SENTENCE} ${EXAMPLE}. ${CALCULATED}`]])),
    ...Object.fromEntries(['packages/ui/src/AddonOffer.tsx', 'packages/terminal/src/cli.ts'].map((f) => [f, [`${SENTENCE} ${EXAMPLE}. ${CALCULATED}`]])),
    'packages/terminal/src/layout.ts': ['For real percentages, about 250 more tokens per call to Claude:'],
  }

  test.each(Object.entries(SAYS))('is said with the same words in %s', (file, sentences) => { for (const sentence of sentences) expect(flat(read(file))).toContain(sentence) })
  /** The calculation itself, and tests of what the apps show. */
  const ELSEWHERE = ['docs/how-it-works.md', 'packages/engine/test/documents.test.ts', 'packages/terminal/test/cli.test.ts', 'packages/terminal/test/model.test.ts', 'packages/ui/test/settings.test.tsx']
  test('has its numbers in no other file', () => {
    // The public repository also has the finished plugin. Its files are named here by their source, and built-plugin.test.ts proves that they say the same.
    const found = filesOf(root).filter((f) => /\.(?:md|tsx?|mjs|json)$/.test(f) && !f.startsWith('docs/superpowers/') && f !== 'package-lock.json' && /\b250 (?:more|tokens)\b|\b12,500\b|\b17,500\b/.test(flat(read(f))))
    expect([...new Set(found.map((f) => f.replace(/^plugin\//, 'packages/addon/')))].sort()).toEqual([...Object.keys(SAYS), ...ELSEWHERE].sort())
  })
  test('is never said per request, run or task, and no place has another number', () => {
    for (const file of new Set([...pages, ...Object.keys(SAYS)])) {
      const text = flat(read(file))
      expect(text, file).not.toMatch(/\b[\d,]+ (?:extra|more)\b[^.:]*\b(?:requests?|runs?|tasks?)\b|\btokens (?:per|(?:with|for) (?:each|every)) (?:request|run|task)\b/)
      for (const [, number] of text.matchAll(/([\d,]+)(?: extra| more)?(?: tokens)? (?:each time a subagent|per call to Claude)/g)) expect(number, file).toBe('250')
    }
  })

  const part = () => partOf('docs/how-it-works.md', '## What the plugin costs').split('\n### ')[0]!, number = (text: string) => Number(text.replaceAll(',', ''))
  function numbers() {
    const [, times, size, instruction] = /(\d+) × (\d+) = ([\d,]+)/.exec(part())!, [, lines] = /assumed to be about (\d+) tokens, read up to/.exec(part())!, [, more] = /up to ([\d,]+) \|/.exec(part())!, [, from, to] = /([\d,]+) to ([\d,]+)\*\*/.exec(part())!
    return { times: number(times!), size: number(size!), instruction: number(instruction!), lines: number(lines!), more: number(more!), from: number(from!), to: number(to!) }
  }
  /** From a small test with Claude Haiku 5.5. All other numbers are calculated from these on the pages, and rounded there. */
  const MEASURED = { lettersPerToken: 3.2, note: 145 }
  const near = (exact: number, said: number) => expect(Math.abs(exact - said) / said, `${exact} is said as ${said}`).toBeLessThan(0.1)
  const fits = (text: string, tokens: number) => near(text.length / MEASURED.lettersPerToken, tokens)
  test('has an example that is a calculation, adds up, and is the one that the other pages give', () => {
    const { times, size, instruction, lines, more, from, to } = numbers()
    expect(part()).toContain('calculated and not measured')
    expect(instruction).toBe(times * size); expect(more).toBe(times * lines); expect([from, to]).toEqual([instruction, instruction + more])
    expect(EXAMPLE).toBe(`With ${times} calls that makes about ${inEnglish(from)} to ${inEnglish(to)} tokens`)
    expect(flat(part())).toContain(`one token was about ${MEASURED.lettersPerToken} letters in the tasks that the agents got`)
    const [, steps, announced] = /about (\d+) tokens for the instruction about the steps, and about (\d+) for/.exec(flat(part()))!
    fits(CHECKLIST, number(steps!)); fits(ANNOUNCEMENT, number(announced!)); expect(number(steps!) + number(announced!)).toBe(size)
    expect(flat(part())).toContain(`takes ${times} × ${announced} = ${inEnglish(times * number(announced!))} tokens off`)
  })
  test('says what trouble adds: a note, a lesson and a reminder, calculated in the same example', () => {
    const { times } = numbers(), trouble = flat(partOf('docs/how-it-works.md', '### When there is trouble'))
    const [, note, lesson, both] = /The note has about (\d+) tokens and the lesson at most about (\d+), together about (\d+)/.exec(trouble)!.map(Number), reminder = Number(/The reminder has about (\d+) tokens/.exec(trouble)![1])
    // The longest lesson, with the mark in front of it.
    near(MEASURED.note, note!); fits(FAILING_NOTE, note!); fits(`[[lesson]] ${'x'.repeat(300)}`, lesson!); fits(REMINDER, reminder); expect(note! + lesson!).toBe(both); expect(trouble).toContain(`about ${MEASURED.note} tokens in our test`); expect(trouble).toContain('Only the note was measured well enough to use'); expect(trouble).toContain('The rest is calculated')
    expect(trouble).toContain(`at most ${times} × ${both} = ${inEnglish(times * both!)} tokens`); expect(trouble).toContain(`${times} × ${reminder} = ${inEnglish(times * reminder)}`)
    expect(flat(partOf('README.md', '## What costs Claude tokens'))).toContain(`together about ${both} tokens`); expect(flat(read('README.md'))).toContain(`about ${note} tokens`)
  })
  test('says that twice as many calls make about twice as many tokens', () => {
    const { times, size, lines } = numbers()
    expect(part()).toContain('about twice as many tokens'); near((2 * times * size + 2 * times * lines) / (times * (size + lines)), 2)
  })
  test('of /subherd:open: the whole conversation, which a long pause makes dearer, and npx is free', () => {
    for (const file of ['README.md', 'packages/addon/README.md', 'packages/vscode/README.md']) expect(flat(read(file)), file).toMatch(/reads the whole conversation again\. In a long session that can be many tokens\. Most of them come from the cache, unless you paused for long: then they cost more\. [^#]*`npx subherd` in a terminal does the same for nothing\./)
  })
})

// A price or an amount would be a guess that reads like a bill. Numbers of tokens are all there is.
describe('money', () => {
  const AMOUNT = /[$€£]\s?\d|\d ?(?:cents?|dollars?|USD)\b|\b(?:one|a|half a|thirds? of a) cent\b|\bAPI[- ]prices?\b/i
  test('is named on no page for users', () => {
    // What was tried, and what it cost then, is history.
    const found = [...pages.filter((page) => !page.startsWith('docs/superpowers/') && page !== 'docs/checklist-trial.md'), 'packages/addon/.claude-plugin/plugin.json', 'packages/addon/.claude-plugin/marketplace.json']
    for (const file of found) expect(flat(read(file)), file).not.toMatch(AMOUNT)
  })
  test('is in nothing that a screen is made of', () => {
    const sources = filesOf(root).filter((f) => /^packages\/(?:(?:engine|ui|terminal|vscode|host|desktop)\/src\/|addon\/(?:hooks|skills)\/|addon\/\w+\.mjs$)/.test(f) && /\.(?:tsx?|mjs|json|md|html)$/.test(f))
    expect(sources.length).toBeGreaterThan(40)
    // "$1" in a replacement is no amount, so here a sum has its cents or a sign before it.
    for (const file of sources) expect(read(file), file).not.toMatch(/[~<]\$(?:\d|\$\{)|\$\d+\.\d|\bAPI[- ]prices?\b|\b(?:formatCost|costOf|PRICES_AS_OF)\b/i)
  })
})

describe('the form for faults', () => {
  type Part = { type: string; id?: string; attributes: { label?: string; value?: string; options?: string[] }; validations?: { required?: boolean } }
  const form = () => load(read('.github/ISSUE_TEMPLATE/fault.yml')) as { name: string; description: string; body: Part[] }

  test('begins with the warning about logs', () => {
    const [first] = form().body
    expect(first!.type).toBe('markdown'); expect(first!.attributes.value).toMatch(/^\W*Logs contain your prompts and code\. Don't paste them\./)
  })

  test('then asks for version, system and steps, and GitHub can show it', () => {
    const { name, description, body } = form(), asked = body.slice(1)
    expect([name, description].every((t) => typeof t === 'string' && t.length > 3)).toBe(true)
    const ids = asked.map((p) => p.id), at = ['version', 'system', 'steps'].map((id) => ids.indexOf(id))
    expect(at).not.toContain(-1); expect(at).toEqual([...at].sort((a, b) => a - b)); expect(new Set(ids).size).toBe(ids.length)
    for (const id of ['version', 'system', 'steps']) expect(asked.find((p) => p.id === id)!.validations?.required).toBe(true)
    for (const { type, id, attributes } of asked) {
      expect(['input', 'textarea', 'dropdown', 'checkboxes']).toContain(type); expect(id).toMatch(/^[\w-]+$/); expect(attributes.label).toBeTruthy()
      if (type === 'dropdown') expect(new Set(attributes.options).size).toBe(attributes.options!.length)
    }
  })
})

test('a weakness is reported in private, on GitHub', () => {
  const page = read('SECURITY.md')
  expect(page).toContain('Report a vulnerability'); expect(page).toContain(`${REPOSITORY}/security`); expect(page).toContain(APP_NAME)
})

test('the page about the token limit has the exact sentence, the name of the switch, and what was not tried', () => {
  const part = partOf('docs/how-it-works.md', '## A token limit'); expect(quotesIn(part)).toEqual([stopReason(5_200_000, 5_000_000)])
  const name = 'Stop an agent that passes its limit'; expect(read('packages/ui/src/Settings.tsx')).toContain(name); for (const page of ['README.md', 'docs/how-it-works.md', 'packages/addon/README.md']) expect(flat(read(page)), page).toContain(name)
  expect(read('packages/ui/src/card-text.ts')).toContain('Stopped at your limit'); expect(flat(part)).toContain('"Stopped at your limit"')
})

test('every heading in the list of changes is a version alone, and a release finds its text there', () => {
  const changes = read('CHANGELOG.md'), versions = [...changes.matchAll(/^## (.+)$/gm)].map(([, heading]) => heading!); expect(versions.at(-1)).toBe('1.0.0-beta.2')
  for (const version of versions) {
    expect(isVersion(version), version).toBe(true)
    const notes = notesFor({ version, extension: '0.9.0', repository: PLACE, isSigned: true, changes, npmTag: 'latest' }), [entry] = changes.split(`\n## ${version}\n`)[1]!.split('\n## '); expect(entry!.trim().length).toBeGreaterThan(20); expect(notes.startsWith(`${entry!.trim()}\n`), version).toBe(true)
  }
})

test('whoever helps is told to use the branch next, as a pull request to main also says', () => {
  const page = read('CONTRIBUTING.md'); expect(page).toContain('Send pull requests to the branch `next`, not to `main`'); expect(page).toContain('change its base to `next`, then close and reopen it')
})

test('who installs with npm learns which version that is', () => { for (const page of ['README.md', 'docs/install.md']) expect(read(page), page).toContain('`npm install -g subherd` installs the newest version. As long as there is no finished one, that is the newest early version.') })
