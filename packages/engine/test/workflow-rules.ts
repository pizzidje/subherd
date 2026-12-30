// The rules that keep a stranger, a changed action or a careless line away from the owner's keys and from everything that
// publishes. `problems` takes the texts of the workflow files, so that the tests can also break one and see it noticed.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { ACTIONS, EXPECTED } from './workflow-steps.js'

export type Files = Record<string, string>
interface Step { name?: string; id?: string; if?: string; uses?: string; run?: string; shell?: string; with?: Record<string, unknown>; env?: Record<string, unknown>; [more: string]: unknown }
interface Job { needs?: string | string[]; if?: string; uses?: string; environment?: unknown; permissions?: unknown; steps?: Step[]; env?: unknown; [more: string]: unknown }
interface Workflow { on: unknown; permissions?: unknown; jobs: Record<string, Job>; [more: string]: unknown }

const root = join(import.meta.dirname, '../../..')
const json = (file: string) => JSON.parse(readFileSync(join(root, file), 'utf8'))
/** Where the public project is. Nothing may be published from another one. */
const PUBLIC = /github\.com\/([^/]+\/[^/.]+)/.exec(json('packages/terminal/package.json').repository.url)![1]!

/** What starts each file, and nothing else does. */
const STARTS: Record<string, unknown> = {
  'test.yml': { push: { branches: ['main', 'next'] }, pull_request: null, workflow_call: null },
  'release.yml': { push: { tags: ['v*'] } },
  'publish.yml': { release: { types: ['published'] } },
}
/** Everything that a job may do besides reading. The one that writes to the project makes a draft, see scripts/release/draft.mjs. */
const RIGHTS: Record<string, string[]> = {
  'release.yml sums': ['id-token', 'attestations'], 'release.yml draft': ['contents'],
  'publish.yml npm': ['id-token'], 'publish.yml marketplace': ['id-token'],
}
/** The jobs that wait for the owner's click, each in an environment of its own. */
const ENVIRONMENTS: Record<string, string> = { 'release.yml mac': 'mac-app', 'publish.yml npm': 'npm', 'publish.yml marketplace': 'marketplace', 'publish.yml open-vsx': 'open-vsx' }
/** Each secret with the one step that sees it. */
const SECRETS: Record<string, string> = {
  CSC_LINK: 'release.yml mac: node scripts/release/mac.mjs', CSC_KEY_PASSWORD: 'release.yml mac: node scripts/release/mac.mjs',
  APPLE_API_KEY_BASE64: 'release.yml mac: node scripts/release/mac.mjs', APPLE_API_KEY_ID: 'release.yml mac: node scripts/release/mac.mjs', APPLE_API_ISSUER: 'release.yml mac: node scripts/release/mac.mjs',
  OVSX_PAT: 'publish.yml open-vsx: npx --no -- ovsx publish "$FILE"',
}
/** The commands that put something into a store, each in its own job. */
const UPLOADS: [RegExp, string][] = [[/\bnpm\s+(stage\s+)?publish\b/, 'publish.yml npm'], [/\bvsce\s+publish\b/, 'publish.yml marketplace'], [/\bovsx\s+publish\b/, 'publish.yml open-vsx']]
/** Computers of GitHub. One of somebody's own would keep what a run leaves behind. */
const COMPUTERS = ['macos-latest', 'macos-15-intel', 'windows-latest', 'ubuntu-latest', 'ubuntu-24.04']
/** What each action is told. A misspelled setting would only be ignored. */
const SETTINGS: Record<string, string[]> = {
  checkout: ['persist-credentials', 'fetch-depth'], 'setup-node': ['node-version', 'cache', 'package-manager-cache'], attest: ['subject-checksums'],
  'upload-artifact': ['name', 'path', 'if-no-files-found', 'retention-days', 'compression-level'], 'download-artifact': ['name', 'path'],
}

/** When something runs. Any other condition could leave out a step that has to run. */
const CONDITIONS = ["runner.os == 'Linux'", "runner.os != 'Linux'", '${{ !github.event.repository.private }}', `github.repository == '${PUBLIC}'`, "github.base_ref == 'main'"]
/** Variables of steps in test.yml. NODE_OPTIONS and others like it could change what a step does. */
const TEST_VARIABLES = ['VERSION']

const isMap = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** Without the order of the keys, which means nothing in YAML. */
const sorted = (value: unknown): unknown => (Array.isArray(value) ? value.map(sorted) : isMap(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => [key, sorted(inner)])) : value)
const alike = (a: unknown, b: unknown) => same(sorted(a), sorted(b))
/** Every text in a value with the way to it. */
function* textsIn(value: unknown, way: string[] = []): Generator<[string, string]> {
  if (typeof value === 'string') yield [way.join('.'), value]
  else if (typeof value === 'object' && value !== null) for (const [key, inner] of Object.entries(value)) yield* textsIn(inner, [...way, key])
}
const needsOf = (job: Job | undefined) => [job?.needs ?? []].flat()
/** All jobs that have to end well before this one starts. */
function before(jobs: Record<string, Job>, name: string, seen = new Set<string>()): Set<string> {
  for (const other of needsOf(jobs[name])) if (!seen.has(other)) { seen.add(other); before(jobs, other, seen) }
  return seen
}

/** A step without what only people read, and its action without the commit. */
const bare = ({ name: _, uses, ...step }: Step) => ({ ...step, ...(uses === undefined ? {} : { uses: uses.replace(/^actions\/([\w-]+)@.*$/, '$1') }) })
/** Where a file is not exactly what it has to be. */
function differences(file: string, { jobs, ...whole }: Workflow): string[] {
  const { jobs: wantedJobs, ...wantedWhole } = EXPECTED[file]!, found: string[] = [], keysOf = (a: object, b: object) => [...new Set([...Object.keys(a), ...Object.keys(b)])]
  for (const key of keysOf(whole, wantedWhole)) if (!alike(whole[key], wantedWhole[key])) found.push(`${file}: ${key} is not what it has to be.`)
  for (const name of keysOf(jobs, wantedJobs)) {
    const { steps = [], ...job } = jobs[name] ?? {}, { steps: wanted = [], ...wantedJob } = (wantedJobs[name] ?? {}) as Job
    if (!jobs[name] || !wantedJobs[name]) { found.push(`${file} ${name}: the job is ${jobs[name] ? 'one too many' : 'missing'}.`); continue }
    for (const key of keysOf(job, wantedJob)) if (!alike(job[key], wantedJob[key])) found.push(`${file} ${name}: ${key} is not what it has to be.`)
    for (let at = 0; at < Math.max(steps.length, wanted.length); at++) if (!steps[at] || !alike(bare(steps[at]!), wanted[at])) { found.push(`${file} ${name}: step ${at + 1} is not the one that has to be there.`); break }
  }
  return found
}

function problemsOfStep(file: string, name: string, step: Step): string[] {
  const place = `${file} ${name}`, run = step.run ?? '', what = `${place}: ${step.uses ?? run.split('\n')[0]}`, found: string[] = []
  const isForPeople = file !== 'test.yml'
  if (step.uses !== undefined) {
    const [, action] = /^actions\/([\w-]+)@[0-9a-f]{40}$/.exec(step.uses) ?? []
    if (!action || !ACTIONS[action]) found.push(`${what} is no known action of GitHub with a full commit.`)
    else for (const key of Object.keys(step.with ?? {})) if (!SETTINGS[action]?.includes(key)) found.push(`${what} is told ${key}.`)
    // The version beside a commit is only a remark, and a commit can come from anybody's copy of the project.
    if (action && ACTIONS[action] && !step.uses.endsWith(`@${ACTIONS[action].commit}`)) found.push(`${what}: ${action} has to be ${ACTIONS[action].version}, ${ACTIONS[action].commit}.`)
    if (action === 'checkout' && step.with?.['persist-credentials'] !== false) found.push(`${what} leaves its key in the folder.`)
    if (action === 'setup-node' && isForPeople && (step.with?.['package-manager-cache'] !== false || 'cache' in step.with)) found.push(`${what} may use a cache.`)
  }
  // Text from outside could hold commands. A variable in quotes, or one that a script reads, can't.
  for (const key of ['run', 'shell', 'working-directory']) if (String(step[key] ?? '').includes('${{')) found.push(`${what} has an expression in ${key}.`)
  if (step['continue-on-error'] !== undefined) found.push(`${what} may fail.`)
  if (step.if !== undefined && !CONDITIONS.includes(step.if)) found.push(`${what} runs only when ${step.if}.`)
  if (step.shell !== undefined && step.shell !== 'bash') found.push(`${what} runs in ${step.shell}.`)
  if (!isForPeople) for (const variable of Object.keys(step.env ?? {})) if (!TEST_VARIABLES.includes(variable)) found.push(`${what} gets the variable ${variable}.`)
  if (/\bcurl\b|\bwget\b|Invoke-WebRequest|\bnpx\s+(?!--no -- )|@latest\b/i.test(run)) found.push(`${what} fetches a program that nobody fixed.`)
  if (isForPeople && /\bnpm\s+(ci|i|install)\b(?!.*--ignore-scripts)/.test(run)) found.push(`${what} lets packages run their own programs.`)
  for (const [upload, where] of UPLOADS) if (upload.test(run) && place !== where) found.push(`${what} publishes in the wrong job.`)
  if (/\bgh\b/.test(run)) found.push(`${what} uses gh outside of the tested scripts.`)
  if (file === 'publish.yml' && /\bnpm\s+(run|pack|test)\b|build|package\.mjs/.test(run)) found.push(`${what} builds what should only be passed on.`)
  for (const [, script] of run.matchAll(/\bnode\s+((?:scripts|packages)\/\S+)/g)) if (!existsSync(join(root, script!))) found.push(`${what} starts ${script}, which is not there.`)
  for (const [, script] of run.matchAll(/\bnpm\s+(?:run\s+)?(test|(?<=run\s)[\w:]+)/g)) if (!json('package.json').scripts[script!]) found.push(`${what} runs ${script}, which package.json does not have.`)
  return found
}

function problemsOfJob(file: string, name: string, job: Job, jobs: Record<string, Job>): string[] {
  const place = `${file} ${name}`, found: string[] = [], rights = job.permissions ?? (file === 'test.yml' ? {} : undefined)
  if (!isMap(rights)) found.push(`${place} does not say what it may do.`)
  else for (const [right, how] of Object.entries(rights)) if (how !== 'read' && !(how === 'write' && RIGHTS[place]?.includes(right))) found.push(`${place} may ${how} ${right}.`)
  if (job.environment !== ENVIRONMENTS[place]) found.push(`${place} is in the environment ${JSON.stringify(job.environment)}, and should be in ${ENVIRONMENTS[place]}.`)
  if (job['continue-on-error'] !== undefined) found.push(`${place} may fail.`)
  if (job.if !== undefined && !CONDITIONS.includes(job.if)) found.push(`${place} runs only when ${job.if}.`)
  if (job.env !== undefined) found.push(`${place} gives variables to every step.`)
  if (job.defaults !== undefined && !same(job.defaults, { run: { shell: 'bash' } })) found.push(`${place} changes how every step runs.`)
  if (job.container !== undefined || job.services !== undefined) found.push(`${place} runs a program from elsewhere.`)
  if (job.uses !== undefined) {
    if (job.uses !== './.github/workflows/test.yml') found.push(`${place} uses ${job.uses}.`)
    if (job.secrets !== undefined) found.push(`${place} passes secrets on.`)
  } else {
    if (typeof job['timeout-minutes'] !== 'number') found.push(`${place} has no end.`)
    const matrix = (job.strategy as { matrix?: { os?: string[]; include?: { os?: string }[] } } | undefined)?.matrix, on = job['runs-on']
    const computers = on === '${{ matrix.os }}' ? [...(matrix?.os ?? []), ...(matrix?.include ?? []).map((one) => one.os)] : [on]
    for (const computer of computers) if (!COMPUTERS.includes(String(computer))) found.push(`${place} runs on ${String(computer)}.`)
  }
  if (file === 'publish.yml') {
    if (name === 'check' ? job.if !== `github.repository == '${PUBLIC}'` : job.if !== undefined || !same(needsOf(job), ['check'])) found.push(`${place} could start without the check.`)
  }
  if (place === 'release.yml draft') for (const other of Object.keys(jobs)) if (other !== name && !before(jobs, name).has(other)) found.push(`${place} does not wait for ${other}.`)
  // The owner's click and the key come after everything that can go wrong without them.
  if (place === 'release.yml mac' && !['check', 'test', 'app'].every((other) => before(jobs, name).has(other))) found.push(`${place} does not wait for the tests.`)
  return [...found, ...(job.steps ?? []).flatMap((step) => problemsOfStep(file, name, step))]
}

/** Where a secret, or the key that GitHub gives to every job, stands in the wrong place. */
function problemsOfKeys(file: string, workflow: Workflow): string[] {
  const found: string[] = []
  for (const [way, text] of textsIn(workflow)) for (const [, inside] of text.matchAll(/\$\{\{([^]*?)\}\}/g)) {
    const [, job, step, variable] = /^jobs\.([\w-]+)\.steps\.(\d+)\.env\.(\w+)$/.exec(way) ?? []
    if (/secrets/i.test(inside!)) {
      const [, secret] = /^\s*secrets\.(\w+)\s*$/.exec(inside!) ?? []
      const run = job && workflow.jobs[job]!.steps![Number(step)]!.run?.trim().replace(/^exec /, '')
      if (!secret || secret !== variable || SECRETS[secret] !== `${file} ${job}: ${run}`) found.push(`${file} shows a secret at ${way}.`)
    } else if (/github\s*(\.\s*token|\[)|toJSON|\bgithub\s*$|\*/i.test(inside!) && !(variable === 'GH_TOKEN' && inside!.trim() === 'github.token')) found.push(`${file} shows its key at ${way}.`)
  }
  return found
}

export function problems(files: Files): string[] {
  const names = Object.keys(files).sort(), found = same(names, Object.keys(STARTS).sort()) ? [] : [`The workflows are ${names.join(', ')}.`]
  for (const [file, text] of Object.entries(files)) {
    const workflow = parse(text) as Workflow
    if (!same(workflow.on, STARTS[file])) found.push(`${file} starts by ${JSON.stringify(workflow.on)}.`)
    if (!isMap(workflow.permissions) || Object.values(workflow.permissions).some((how) => how !== 'read')) found.push(`${file} may do more than read, before any job says so.`)
    if (workflow.env !== undefined) found.push(`${file} gives variables to every job.`)
    if (workflow.defaults !== undefined && !same(workflow.defaults, { run: { shell: 'bash' } })) found.push(`${file} changes how every step runs.`)
    if (EXPECTED[file]) found.push(...differences(file, workflow))
    // Who reads the file has to see which version a commit is.
    for (const line of text.split('\n')) {
      const [, action, commit, version] = /\bactions\/([\w-]+)@([0-9a-f]{40}) # (v\d+\.\d+\.\d+)$/.exec(line) ?? []
      if (/\buses\W+actions\//.test(line) && !version) found.push(`${file} does not name the version: ${line.trim()}`)
      if (action && ACTIONS[action] && (commit !== ACTIONS[action].commit || version !== ACTIONS[action].version)) found.push(`${file}: ${action} has to be ${ACTIONS[action].version}, ${ACTIONS[action].commit}.`)
    }
    for (const [name, job] of Object.entries(workflow.jobs)) found.push(...problemsOfJob(file, name, job, workflow.jobs))
    found.push(...problemsOfKeys(file, workflow))
  }
  // One action, one version, in every file.
  const versions = Map.groupBy(Object.values(files).flatMap((text) => [...text.matchAll(/actions\/([\w-]+)(@\S+ # \S+)/g)]), ([, action]) => action)
  for (const [action, uses] of versions) if (new Set(uses.map(([, , version]) => version)).size > 1) found.push(`${action} is used in several versions.`)
  return found
}
