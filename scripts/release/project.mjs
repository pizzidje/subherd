// What the steps of a release need to know about the project: its versions and its place, from its own manifests.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

export const PLUGIN = 'packages/addon/.claude-plugin/plugin.json', TERMINAL = 'packages/terminal/package.json', EXTENSION = 'packages/vscode/package.json'
const read = (root, file) => JSON.parse(readFileSync(join(root, file), 'utf8'))

/** All manifests with a version, by their paths. */
export function manifestsOf(root) {
  const packages = readdirSync(join(root, 'packages')).map((name) => `packages/${name}/package.json`).filter((file) => existsSync(join(root, file)))
  return new Map([...packages, PLUGIN].sort().map((file) => [file, read(root, file)]))
}

/** The version of the apps, the one of the extension, which the Marketplace wants without a suffix, and the public project. */
export function versionsOf(root) {
  const { version, repository } = read(root, TERMINAL), place = /github\.com\/([\w.-]+\/[\w.-]+?)(\.git)?$/.exec(repository?.url ?? '')
  if (!place) throw new Error(`${TERMINAL} does not name the project on GitHub.`)
  return { version, extension: read(root, EXTENSION).version, repository: place[1] }
}

const NUMBERS = /^\d+\.\d+\.\d+$/, VERSION = /^\d+\.\d+\.\d+(-[0-9a-z]+(\.[0-9a-z]+)*)?$/
export const isVersion = (text) => typeof text === 'string' && VERSION.test(text)
export const isPlainVersion = (text) => isVersion(text) && NUMBERS.test(text)
/** A version with a suffix, for those who want to try something early. */
export const isPreview = (version) => version.includes('-')
/** A version that only tries how a release is built. It never goes to anybody. */
export const isTrial = (version) => /^0\.0\.0(-|$)/.test(version)

/** Below, at or above zero, as `a` comes before, with or after `b`. This is the order of semver.org, without build numbers, which no version here has. */
export function compareVersions(a, b) {
  const [first, second] = [a, b].map((version) => { const [numbers, ...rest] = version.split('-'); return { numbers: numbers.split('.').map(Number), words: rest.join('-').split('.').filter(Boolean) } })
  for (const i of [0, 1, 2]) if (first.numbers[i] !== second.numbers[i]) return first.numbers[i] - second.numbers[i]
  // A finished version comes after every early one.
  if (!first.words.length || !second.words.length) return second.words.length - first.words.length
  for (let i = 0; i < Math.max(first.words.length, second.words.length); i++) {
    const [x, y] = [first.words[i], second.words[i]]
    if (x === y) continue
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1
    const [isNumber, isOther] = [x, y].map((word) => /^\d+$/.test(word))
    if (isNumber && isOther) return Number(x) - Number(y)
    return isNumber !== isOther ? (isNumber ? -1 : 1) : x < y ? -1 : 1
  }
  return 0
}

/** Runs `main` when the program was started with this file. A mistake is said in one line. */
export async function start(file, main) {
  if (!process.argv[1] || realpathSync(process.argv[1]) !== realpathSync(file)) return
  try { process.exitCode = (await main(process.argv.slice(2))) ?? 0 } catch (error) { console.error(error.message); process.exitCode = 1 }
}
/** Says what is wrong, or that nothing is, and gives back how the program ends. */
export const report = (problems, fine) => { console.log(problems.join('\n') || fine); return problems.length ? 1 : 0 }
