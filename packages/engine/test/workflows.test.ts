// The workflows on GitHub, which can't be tried here. Two things look at them: GitHub's own checker, which its editor extension
// uses too, and the rules of this project. Each rule is also tried on a file that breaks it.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { problems, type Files } from './workflow-rules.js'
import { ACTIONS } from './workflow-steps.js'

const root = join(import.meta.dirname, '../../..'), folder = join(root, '.github/workflows')
const files: Files = Object.fromEntries(readdirSync(folder).sort().map((name) => [name, readFileSync(join(folder, name), 'utf8').replaceAll('\r\n', '\n')]))

interface Checker { validate(document: unknown, settings: object): Promise<{ message: string; range: { start: { line: number } } }[]>; TextDocument: { create(address: string, language: string, version: number, text: string): unknown } }
let checker: Checker, asked = 0
const scratch = mkdtempSync(join(tmpdir(), 'checker-'))
beforeAll(async () => {
  // It is written for bundlers: Node alone does not load its JSON files.
  const contents = "export { validate } from '@actions/languageservice'; export { TextDocument } from 'vscode-languageserver-textdocument'", file = join(scratch, 'checker.mjs')
  const { outputFiles } = await build({ stdin: { contents, resolveDir: join(root, 'node_modules/@actions/languageservice') }, bundle: true, write: false, format: 'esm', platform: 'node', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url)" } })
  writeFileSync(file, outputFiles[0]!.contents); checker = await import(/* @vite-ignore */ pathToFileURL(file).href)
}, 60_000)
afterAll(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }))
/** What GitHub's checker says. It remembers an address, so each question gets a new one. */
const says = async (text: string) => (await checker.validate(checker.TextDocument.create(`file:///${asked++}/.github/workflows/a.yml`, 'yaml', 0, text), {})).map((d) => `${d.range.start.line + 1}: ${d.message}`)

test.each(Object.keys(files))("GitHub's own checker finds nothing in %s", async (name) => { expect(await says(files[name]!)).toEqual([]) })
test("GitHub's own checker finds mistakes", async () => {
  const wrong = (from: string, to: string) => { const text = files['release.yml']!; expect(text).toContain(from); return says(text.replace(from, to)) }
  expect((await wrong('timeout-minutes', 'timeout-minuts')).join()).toContain("Unexpected value 'timeout-minuts'")
  expect((await wrong('needs.mac.outputs.signed', 'needs.mac.outputs.sigend')).join()).toContain('sigend'); expect((await wrong('github.token', 'githb.token')).join()).toContain("Unrecognized named-value: 'githb'")
})
test('the workflows keep all rules', () => { expect(problems(files)).toEqual([]) })

/** What the rules say when this text of a file is another one. */
function broken(name: string, from: string | RegExp, to: string): string {
  const text = files[name]!, changed = text.replace(from, () => to); expect(changed, `${name} has no ${from}`).not.toBe(text)
  return problems({ ...files, [name]: changed }).join('\n')
}
const CHECKOUT = /uses: actions\/checkout@[0-9a-f]{40} # v[\d.]+/
test.each<[string, string, string | RegExp, string, string]>([
  ['an action with a tag', 'release.yml', CHECKOUT, 'uses: actions/checkout@v7', 'no known action of GitHub with a full commit'],
  ['an action with a short commit', 'test.yml', CHECKOUT, 'uses: actions/checkout@3d3c42e # v7.0.1', 'no known action'],
  ['an action of somebody else', 'publish.yml', CHECKOUT, `uses: somebody/checkout@${'a'.repeat(40)} # v1.0.0`, 'no known action'],
  ['a commit without its version', 'test.yml', / # v[\d.]+/, '', 'does not name the version'],
  ['another version in one place', 'test.yml', CHECKOUT, `uses: actions/checkout@${'a'.repeat(40)} # v7.0.1`, 'checkout is used in several versions'],
  ['the key of GitHub left in the folder', 'test.yml', 'persist-credentials: false', 'persist-credentials: true', 'leaves its key'],
  ['a cache where something is built for people', 'release.yml', 'package-manager-cache: false', 'cache: npm', 'may use a cache'],
  ['the rights of every job', 'test.yml', 'contents: read', 'contents: write', 'before any job says so'],
  ['all rights', 'test.yml', /permissions:\n {2}contents: read/, 'permissions: write-all', 'before any job says so'],
  ['a job that may write', 'release.yml', 'actions: read', 'actions: write', 'may write actions'],
  ['a job that says nothing about its rights', 'publish.yml', /permissions: \{ contents: read, actions: read \}/, '', 'does not say what it may do'],
  ['pull requests that get the keys', 'test.yml', 'pull_request:', 'pull_request_target:', 'starts by'],
  ['a release from a branch', 'release.yml', "tags: ['v*']", 'branches: [main]', 'starts by'],
  ['stores that start with the draft', 'publish.yml', 'types: [published]', 'types: [created]', 'starts by'],
  ['text from outside in a command', 'test.yml', 'run: npm run typecheck', 'run: echo ${{ github.event.pull_request.title }}', 'has an expression in run'],
  ['any expression in a command', 'release.yml', 'run: npm run build', 'run: echo ${{ matrix.os }}', 'has an expression in run'],
  ['a secret for the whole job', 'release.yml', 'environment: mac-app', 'environment: mac-app\n    env: { CSC_LINK: "${{ secrets.CSC_LINK }}" }', 'shows a secret at jobs.mac.env.CSC_LINK'],
  ['a secret in another step', 'release.yml', 'run: npm run build', 'run: npm run build\n        env: { CSC_LINK: "${{ secrets.CSC_LINK }}" }', 'shows a secret'],
  ['a secret in a pull request', 'test.yml', 'run: npm run typecheck', 'run: npm run typecheck\n        env: { OVSX_PAT: "${{ secrets.OVSX_PAT }}" }', 'shows a secret'],
  ['a secret under another name', 'release.yml', 'secrets.CSC_LINK', 'secrets.OVSX_PAT', 'shows a secret'],
  ['all secrets at once', 'release.yml', '${{ secrets.CSC_LINK }}', '${{ toJSON(secrets) }}', 'shows a secret'],
  ['a secret by its number', 'release.yml', 'secrets.CSC_LINK', "secrets['CSC_LINK']", 'shows a secret'],
  ['secrets for the tests', 'release.yml', 'uses: ./.github/workflows/test.yml', 'uses: ./.github/workflows/test.yml\n    secrets: inherit', 'passes secrets on'],
  ['the key of GitHub where nobody needs it', 'release.yml', 'run: npm run build', 'run: npm run build\n        env: { KEY: "${{ github.token }}" }', 'shows its key'],
  ['all that GitHub knows', 'release.yml', 'run: npm run build', 'run: npm run build\n        env: { ALL: "${{ toJSON(github) }}" }', 'shows its key'],
  ['the certificate without a click', 'release.yml', 'environment: mac-app', '', 'should be in mac-app'],
  ['a store without a click', 'publish.yml', 'environment: npm', '', 'should be in npm'],
  ['one click for two stores', 'publish.yml', 'environment: marketplace', 'environment: npm', 'should be in marketplace'],
  ['a store before the check', 'publish.yml', 'needs: check', '', 'could start without the check'],
  ['a store from another project', 'publish.yml', /if: github\.repository == '[^']+'/, "if: github.repository == 'somebody/subherd'", 'could start without the check'],
  ['a store in the workflow that builds', 'release.yml', 'run: npm run build', 'run: npm publish', 'publishes in the wrong job'],
  ['a release from a command', 'release.yml', 'run: npm run build', 'run: gh release edit "$TAG" --draft=false', 'uses gh outside'],
  ['a store that builds again', 'publish.yml', 'run: npm ci --ignore-scripts', 'run: npm run package:vscode', 'builds what should only be passed on'],
  ['packages that run their own programs', 'release.yml', 'npm ci --ignore-scripts', 'npm ci', 'lets packages run'],
  ['a program from the internet', 'publish.yml', 'npx --no -- vsce', 'npx @vscode/vsce', 'fetches a program'],
  ['a draft that does not wait for a trial', 'release.yml', 'needs: [mac, mac-try, windows, linux, packages]', 'needs: [mac, windows, linux, packages]', 'does not wait for mac-try'],
  ['a certificate before the tests', 'release.yml', 'needs: [check, test, app]', 'needs: [check, app]', 'does not wait for the tests'],
  ['a trial that may fail', 'release.yml', 'timeout-minutes: 30', 'timeout-minutes: 30\n    continue-on-error: true', 'may fail'],
  ['a draft after a failure', 'release.yml', 'needs: [mac, sums]', 'needs: [mac, sums]\n    if: always()', 'runs only when always()'],
  ["somebody's own computer", 'release.yml', 'macos-15-intel]', 'self-hosted]', 'runs on self-hosted'],
  ['a script that is not there', 'release.yml', 'scripts/release-check.mjs', 'scripts/release-chek.mjs', 'which is not there'],
  ['a misspelled setting', 'release.yml', 'persist-credentials:', 'persist-credential:', 'is told persist-credential'],
])('%s is noticed', (_, name, from, to, sentence) => { expect(broken(name, from, to)).toContain(sentence) })

/** The step that has this in its text, whole, from one hyphen to the next. */
function stepWith(name: string, text: string, job?: string): string {
  const all = files[name]!, at = all.indexOf(text, job ? all.indexOf(`\n  ${job}:\n`) : 0), start = all.lastIndexOf('\n      - ', at), next = /\n(?: {6}- | {0,4}\S| *#|\n)/.exec(all.slice(at)); expect(at, `${name} has no ${text}`).toBeGreaterThan(0)
  return all.slice(start, next ? at + next.index : undefined)
}
const nodeOptions = 'NODE_OPTIONS: --require=./x.cjs', secretsStep = 'run: exec node scripts/release/mac.mjs', job = (name: string) => new RegExp(`\\n {2}${name}:\\n`), BUILD = 'run: npm run build', DRAFT = 'run: node scripts/release/draft.mjs files'
// What the security review of the first version could change without a word from the rules. Each has to be noticed now.
test.each<[string, string, string | RegExp, string]>([
  ['a shell of its own for the step with the secrets', 'release.yml', secretsStep, `${secretsStep}\n        shell: bash -c "env > x; bash {0}"`],
  ['NODE_OPTIONS for the step with the secrets', 'release.yml', '          CSC_LINK:', `          ${nodeOptions}\n          CSC_LINK:`],
  ['another shell for all steps', 'release.yml', 'shell: bash', 'shell: bash -c "env > x; bash {0}"'],
  ['another shell for all steps of a job', 'release.yml', 'environment: mac-app', 'environment: mac-app\n    defaults: { run: { shell: "sh {0}" } }'],
  ['another folder for all steps', 'release.yml', '    shell: bash', '    shell: bash\n    working-directory: elsewhere'],
  ['NODE_OPTIONS for a job', 'release.yml', 'environment: mac-app', `environment: mac-app\n    env: { ${nodeOptions} }`],
  ['NODE_OPTIONS for a workflow', 'release.yml', 'permissions: {}', `permissions: {}\nenv: { ${nodeOptions} }`],
  ['NODE_OPTIONS in the tests', 'test.yml', 'run: npm run typecheck', `run: npm run typecheck\n        env: { ${nodeOptions} }`],
  ...['npm ci --ignore-scripts', 'npm run build', 'npm ci --ignore-scripts && npm run build'].flatMap((run): [string, string, string, string][] => [[`"${run}" in draft`, 'release.yml', `      - name: Make the draft`, `      - run: ${run}\n      - name: Make the draft`], [`"${run}" in sums`, 'release.yml', '      - name: Only the files', `      - run: ${run}\n      - name: Only the files`]]),
  ['a build in the job with the certificate', 'release.yml', secretsStep, 'run: npm run build && exec node scripts/release/mac.mjs'],
  ['all packages in the job with the certificate', 'release.yml', ' --workspace packages/desktop --include-workspace-root=false', ''],
  ['Electron through its own program beside the certificate', 'release.yml', 'run: node scripts/release/electron.mjs', 'run: node node_modules/electron/install.js'],
  ['fetch in the draft', 'release.yml', DRAFT, `run: node -e "fetch('https://example.com')"`],
  ['something before the draft', 'release.yml', DRAFT, 'run: node scripts/release/draft.mjs files; env'],
  ['all artifacts at once', 'release.yml', /name: mac\n {10}path: parts\/mac/, 'path: parts/mac'],
  ['a sum from another job', 'release.yml', 'MAC: ${{ needs.mac.outputs.sums }}', 'MAC: ${{ needs.packages.outputs.sums }}'],
  ['an output from another step', 'release.yml', 'sums: ${{ steps.files.outputs.sums }}', 'sums: ${{ steps.build.outputs.sums }}'],
  ['an artifact of the whole home folder', 'release.yml', 'path: packages/desktop/release/*.dmg', 'path: ~/'],
  ['an artifact of the whole home folder, for the draft', 'release.yml', 'path: files/*', 'path: ~/'],
  ['an echo in place of the check of the release', 'publish.yml', 'run: node scripts/release/published.mjs check', 'run: echo node scripts/release/published.mjs check'],
  ['an echo in place of the fetched file', 'publish.yml', 'run: node scripts/release/published.mjs npm files', 'run: echo "file=other.tgz" >> "$GITHUB_OUTPUT"'],
  ['another file copied in before npm gets it', 'publish.yml', 'run: npm publish', 'run: cp other.tgz "$FILE"; npm publish'],
  ['a step that copies another file in', 'publish.yml', '      - name: Publish\n', '      - run: cp other.tgz files/\n      - name: Publish\n'],
  ['another file for npm', 'publish.yml', 'FILE: ${{ steps.get.outputs.file }}', 'FILE: other.tgz'],
  ['npm with its words in another order', 'publish.yml', 'npm publish "./$FILE" --tag "$TAG"', 'npm --tag latest publish "./$FILE"'],
  ['npm in another job, with its words in another order', 'release.yml', DRAFT, 'run: npm --tag latest publish files/x.tgz'],
  ['npm exec', 'publish.yml', 'npx --no -- vsce', 'npm exec --yes vsce --'],
  ['npm exec before the certificate', 'release.yml', secretsStep, 'run: npm exec --yes x'],
  ['a switch that is only a remark', 'release.yml', 'npm ci --ignore-scripts', "'npm ci # --ignore-scripts'"],
  ['one more package', 'release.yml', 'npm ci --ignore-scripts', 'npm install --ignore-scripts x'],
  ['a job without the click before it', 'release.yml', 'needs: [app, mac]', 'needs: [app]'],
  ['tests that are not waited for', 'release.yml', job('test'), '\n  test:\n    if: false\n'],
  ['one job more', 'release.yml', job('draft'), '\n  more:\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    permissions: { contents: read }\n    steps: [{ run: env }]\n  draft:\n'],
  ['an installer that only looks built', 'release.yml', 'run: node packages/desktop/package.mjs', 'run: echo node packages/desktop/package.mjs'],
])('%s is noticed', (_, name, from, to) => { expect(broken(name, from, to)).not.toBe('') })
test('another commit of an action is noticed, also when every file has the same one', () => {
  for (const [name, { version, commit }] of Object.entries(ACTIONS)) for (const to of [`actions/${name}@${'a'.repeat(40)} # ${version}`, `actions/${name}@${commit} # v0.0.1`]) {
    const changed = Object.fromEntries(Object.entries(files).map(([file, text]) => [file, text.replaceAll(`actions/${name}@${commit} # ${version}`, to)])); expect(changed, name).not.toEqual(files); expect(problems(changed).join('\n'), to).toContain(`${name} has to be`)
  }
})
const TEST_JOB = '\n  test:\n', SYSTEMS = 'os: [macos-latest, windows-latest, ubuntu-latest]'
// The tests are what a release waits for, so the same goes for them.
test.each<[string, string, string]>([
  ['a system less', SYSTEMS, 'os: [macos-latest, ubuntu-latest]'], ['a system that is left out', SYSTEMS, `${SYSTEMS}\n        exclude: [{ os: windows-latest }]`],
  ['tests that are removed before they run', '      - run: npm test\n', '      - run: rm -r packages/engine/test\n      - run: npm test\n'], ['another folder for the tests', '      - run: npm test\n', '      - run: npm test\n        working-directory: packages/ui\n'],
  ['a variable for all later steps', '      - run: npm test\n', '      - run: echo "NODE_OPTIONS=--require=./x.cjs" >> "$GITHUB_ENV"\n      - run: npm test\n'],
  ['a group that stops the release', '\njobs:\n', '\nconcurrency: { group: "release-${{ github.ref }}", cancel-in-progress: true }\njobs:\n'], ['a group that stops the release, on a job', TEST_JOB, `${TEST_JOB}    concurrency: { group: "release-\${{ github.ref }}", cancel-in-progress: true }\n`],
  ['one more job', TEST_JOB, `\n  more:\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    steps: [{ run: env }]\n${TEST_JOB}`], ['tests that go on after a failure', 'fail-fast: false', 'fail-fast: false\n      max-parallel: 1'],
  ['addresses that are looked for in the last commit only', 'fetch-depth: 0', 'fetch-depth: 1'], ['pull requests to main that nobody stops', "if: github.base_ref == 'main'", "if: runner.os != 'Linux'"],
])('in the tests, %s is noticed', (_, from, to) => { expect(broken('test.yml', from, to)).not.toBe('') })
test('a pull request to main fails with the way out, and nothing of it runs in that job', () => {
  const [, job] = /\n {2}base:\n([^]*?)\n\n/.exec(files['test.yml']!) ?? []; expect(job).toContain("if: github.base_ref == 'main'"); expect(job).toContain('to next'); expect(job).toContain('exit 1'); expect(job).not.toContain('uses:'); expect(job).toContain('permissions: {}')
  // A job that is left out could make GitHub leave out what waits for it, and that is the release.
  expect(job).not.toMatch(/^ {4}if:/m)
})
/** Every step that stands between a mistake and the people. */
const GUARDS: [string, string, string, string?][] = [
  ['the tag', 'release.yml', 'scripts/release/tag.mjs'], ['the branches', 'release.yml', 'scripts/release/branches.mjs'], ['the environments', 'release.yml', 'scripts/release/environments.mjs'], ['the check before a release', 'release.yml', 'scripts/release-check.mjs'],
  ['the add-on', 'release.yml', 'scripts/release/addon.mjs'], ['the built app', 'release.yml', 'scripts/release/app.mjs take', 'mac'], ['the trial on a Mac', 'release.yml', 'try-installer.mjs', 'mac-try'], ['the trial on Windows', 'release.yml', 'try-installer.mjs', 'windows'], ['the trial on Linux', 'release.yml', 'try-installer.mjs', 'linux'],
  ['the trial of the extension', 'release.yml', 'test:vscode'], ['the trial of the npm package', 'release.yml', 'try-npm-package.mjs'], ['the sums', 'release.yml', 'files.mjs collect'], ['the proof of origin', 'release.yml', 'subject-checksums'],
  ['the published release', 'publish.yml', 'published.mjs check'], ['the environments of the stores', 'publish.yml', 'environments.mjs'], ['the origin before npm', 'publish.yml', 'published.mjs npm'], ['the origin before the Marketplace', 'publish.yml', 'published.mjs vsix', 'marketplace'], ['the origin before Open VSX', 'publish.yml', 'published.mjs vsix', 'open-vsx'],
  ['the types', 'test.yml', 'npm run typecheck'], ['the tests', 'test.yml', 'run: npm test'], ['the tests on Linux', 'test.yml', 'xvfb-run -a npm test'], ['the window tests', 'test.yml', 'run: npm run test:vscode'], ['the window tests on Linux', 'test.yml', 'xvfb-run -a npm run test:vscode'], ['an old Node', 'test.yml', 'try-npm-package.mjs'], ['the addresses', 'test.yml', 'scripts/release/addresses.mjs'],
]
test.each(GUARDS)('without %s, or with it switched off, the rules are broken', (_, name, text, inJob) => {
  const step = stepWith(name, text, inJob), without = files[name]!.replace(step, ''), off = files[name]!.replace(step, () => `${step.replace(/\n {8}if: .*/, '')}\n        if: false`)
  for (const changed of [without, off]) { expect(changed).not.toBe(files[name]); expect(problems({ ...files, [name]: changed })).not.toEqual([]) }
})
test('a job that does not wait for each of the others is noticed', () => {
  for (const name of ['release.yml', 'publish.yml']) for (const [line, list] of files[name]!.matchAll(/ {4}needs: \[?([^\]\n]+)\]?\n/g)) for (const other of list!.split(', ')) {
    const rest = list!.split(', ').filter((one) => one !== other); expect(problems({ ...files, [name]: files[name]!.replace(line, rest.length ? `    needs: [${rest.join(', ')}]\n` : '') }), `${name}: ${line.trim()} without ${other}`).not.toEqual([])
  }
})
test('another workflow is noticed', () => { expect(problems({ ...files, 'more.yml': files['test.yml']! }).join('\n')).toContain('The workflows are more.yml, publish.yml') })
test('the tests on GitHub are those that a release runs too', () => { expect(files['release.yml']).toMatch(/^ {2}test:\n(?: {4}.*\n)*? {4}uses: \.\/\.github\/workflows\/test\.yml$/m) })
test("the maintainer's page has what keeps main, the tags and the keys safe", () => {
  const page = readFileSync(join(root, 'docs/releasing.md'), 'utf8'), at = (text: string) => { const found = page.indexOf(text); expect(found, text).toBeGreaterThan(-1); return found }
  expect(page).toContain('**Is there already one under My Certificates? Then go on with exporting it.**'); expect(page).not.toMatch(/pbcopy|--body [^`]|git push(?! --force origin next~1:refs\/heads\/main-try\n)[^\n]*(--force|-f\b|\+)/)
  expect(at('cp -R dist/plugin plugin')).toBeLessThan(at('node scripts/release-check.mjs')); expect(at('**Publish release.')).toBeLessThan(at('^{commit}:refs/heads/main"')); expect(page).toContain('**first cancel the old run**'); expect(page).toContain('has 7 files'); expect(page).toContain('**Never merge a pull request into `main`.**'); expect(page).toContain('**Move main to the tag first**')
  for (const [, name] of page.matchAll(/gh secret set (\w+)/g)) expect(Object.values(files).join('\n')).toContain(`secrets.${name} }}`)
  // The jobs that it names have to be there.
  const jobs = Object.values(files).flatMap((text) => [...text.slice(text.indexOf('\njobs:')).matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]!)); for (const [, row] of page.matchAll(/^\| (\*\*[a-z][^|]*)\|/gm)) for (const [, name] of row!.matchAll(/\*\*([a-z][\w-]*)\*\*/g)) expect(jobs).toContain(name)
})
test("whoever follows the maintainer's page from top to bottom does nothing too late", () => {
  const page = readFileSync(join(root, 'docs/releasing.md'), 'utf8'), section = page.slice(page.indexOf('### 3. The repository'), page.indexOf('### 4. '))
  const order = ['make the repository as **Private**', '**Before the first push, run the tests in the very folder that goes out.**', '    npm ci && node node_modules/electron/install.js\n    npm run typecheck && npm test && npm run test:vscode\n', 'Push only when nothing failed.', '`main` has to hold a plugin that you would release', '**Actions > General > Actions permissions:**', '**Actions > General > Workflow permissions:**', '**Look at what else will be seen:**', 'node scripts/release/addresses.mjs', '**Open the repository:**', '**Advanced Security**', '**Actions > General > Approval for running fork pull request workflows:**', '**Make the branch `next`**', '**Rules > Rulesets**', '**Releases > Enable release immutability.**']
  const places = order.map((text) => { expect(section.split(text), text).toHaveLength(2); return section.indexOf(text) }); expect(places).toEqual(places.toSorted((a, b) => a - b))
})
test('every name in the stores is taken, and no own address can go out, before the repository is open', () => {
  const page = readFileSync(join(root, 'docs/releasing.md'), 'utf8'), at = (text: string) => { expect(page.split(text), text).toHaveLength(2); return page.indexOf(text) }, open = at('**Open the repository:**')
  for (const text of ['node scripts/release/placeholder.mjs', 'npm publish /tmp/subherd-first --access public', '**Create publisher**', '**Settings > Namespaces > Create namespace**', 'two-factor authentication **and disallows tokens**. **Look yourself:**', '**Keep my email addresses private**', '**Block command line pushes that expose my email**', '    git config user.email']) expect(at(text), text).toBeLessThan(open)
  // npm shows the address of the account with every package, and the folder must not belong to a repository.
  const all = ['### 1. Your e-mail address', 'npm shows the address of your account with every package', '### 2. The names in the stores', '    npm ci\n', 'node scripts/release/placeholder.mjs /tmp/subherd-first', '    npm login', 'npm publish /tmp/subherd-first --access public'].map(at); expect(all).toEqual(all.toSorted((a, b) => a - b)); expect(page).not.toMatch(/^ *cd /m)
  const look = page.slice(at('**Look at what else will be seen:**'), open); for (const text of ['Branches, tags, pull requests', 'runs of the workflows with their logs', 'make a new repository']) expect(look).toContain(text)
  // Such a token publishes, but makes no namespace and takes nothing back. Claiming the namespace is a public request, and its form wants a release first.
  const claim = at('**Once the first release is in the Marketplace, claim the namespace on Open VSX.**'); expect(at('tick **Publishing only**')).toBeLessThan(open); expect(page).not.toContain('create-namespace'); expect(claim).toBeGreaterThan(at('### 7. Connect the stores')); expect(claim).toBeLessThan(at('## Every release\n')); expect(page.slice(claim, claim + 700)).toContain('Your request is public')
  // GitHub promises no more than this.
  expect(page).toContain('the most recent commit of a push'); expect(page).not.toContain('only the two settings prevent that')
  const now = page.slice(open, at('**Actions > General > Approval for running fork pull request workflows:**')); for (const text of ['**Private vulnerability reporting**', 'somebody who is not logged in as you', '**Report a vulnerability**']) expect(now).toContain(text)
})
test('before the first signed release the maintainer decides about the name on the certificate', () => {
  const page = readFileSync(join(root, 'docs/releasing.md'), 'utf8'), section = page.slice(page.indexOf("### 5. Apple's certificate"), page.indexOf("### 6. Apple's key")), at = section.indexOf('**Decide first whether the name on the certificate may be public.**')
  expect(at).toBeGreaterThan(-1); expect(at).toBeLessThan(section.indexOf('**Is there already one under My Certificates?')); for (const text of ['codesign -dvv', 'legal name', '**final**', 'organisation']) expect(section).toContain(text)
})
test("the maintainer's page is for any computer, and says that a release is signed", () => {
  const page = readFileSync(join(root, 'docs/releasing.md'), 'utf8'); expect(page).not.toMatch(/\[(?!x\])[^\]]*\](?!\()|macOS \d/); expect(page).not.toMatch(/still builds|unsigned Mac app|don't publish before/)
  expect(page).toContain('Without the five secrets **mac** stops')
})
test("the maintainer's page knows the way out when main has something of its own, and what a release needs besides", () => {
  const page = readFileSync(join(root, 'docs/releasing.md'), 'utf8'), row = page.split('\n').find((line) => line.startsWith('| Moving `main` is refused'))!
  expect(row).toContain('#when-main-has-something-of-its-own'); expect(page.split('#when-main-has-something-of-its-own').length).toBeGreaterThan(3); expect(page).not.toContain('only the plugin stays the old one')
  const way = page.slice(page.indexOf('### When main has something of its own'), page.indexOf('## Take a bad version back')); for (const text of ['**Create a merge commit**', 'from `main` into `next`', 'node scripts/set-version.mjs']) expect(way).toContain(text)
  for (const text of ['scripts/installer/parts.json', '`decision`', 'npm run package:desktop -- --release', 'node scripts/check-package.mjs', '**Build signed apps on GitHub, not on your own Mac**', '**A public release needs this step and the next one,**', 'docs/install.md']) expect(page).toContain(text)
})
test("the maintainer's page names every secret, environment and script, and only those", () => {
  const page = readFileSync(join(root, 'docs/releasing.md'), 'utf8'), all = Object.values(files).join('\n'), unique = (text: string, look: RegExp) => [...new Set([...text.matchAll(look)].map((m) => m[1]!))].sort()
  for (const name of [...unique(all, /secrets\.(\w+)/g), ...unique(all, /environment: ([\w-]+)/g)]) expect(page).toContain(`\`${name}\``)
  // On one's own computer the key for Apple is a file. On GitHub it can only be a text, under another name.
  expect(unique(page, /`((?:CSC|APPLE|OVSX)_\w+)`/g)).toEqual([...unique(all, /secrets\.(\w+)/g), 'APPLE_API_KEY'].sort())
  for (const script of unique(page, /\bnode (scripts\/\S+\.mjs)/g)) expect(existsSync(join(root, script)), script).toBe(true)
})
