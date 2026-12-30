// Installs the npm package as a stranger does, and starts it with the Node that runs this: node scripts/try-npm-package.mjs <file.tgz>
// SUMS holds the sums that the job gave which built it, and another file than that is not installed.
// An old Node has to say in one plain sentence what the app needs, so this file itself also has to run with Node 18.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAgainst } from './release/sums.mjs'

const isWindows = process.platform === 'win32'

/** What `subherd --version` did wrong with this Node. */
export function problemsOf(node, version, { status, stdout, stderr }) {
  const [major, minor] = node.split('.').map(Number), isOld = major < 22 || (major === 22 && minor < 12)
  const wanted = isOld ? [1, '', `Subherd needs Node 22.12 or later. You have ${node}.\n`] : [0, `${version}\n`, '']
  return JSON.stringify([status, stdout, stderr]) === JSON.stringify(wanted) ? [] : [`With Node ${node} it should end with ${JSON.stringify(wanted)}, and it ended with ${JSON.stringify([status, stdout, stderr])}.`]
}

function tryIt(file) {
  const scratch = mkdtempSync(join(tmpdir(), 'npm-package-')), home = join(scratch, 'home'), prefix = join(scratch, 'installed'), node = process.versions.node
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), SUBHERD_HOME: join(home, '.subherd') }
  try {
    mkdirSync(home); mkdirSync(prefix)
    // It brings all it needs, so npm has nothing to fetch.
    execFileSync('npm', ['install', '--global', '--offline', '--no-audit', '--no-fund', '--prefix', prefix, file], { cwd: scratch, env, shell: isWindows, stdio: ['ignore', 'pipe', 'inherit'] })
    const { version } = JSON.parse(readFileSync(join(prefix, isWindows ? '' : 'lib', 'node_modules', 'subherd', 'package.json'), 'utf8')), main = join(prefix, isWindows ? 'subherd.cmd' : 'bin/subherd')
    const start = (...args) => spawnSync(main, args, { cwd: scratch, env, encoding: 'utf8', shell: isWindows })
    const first = start('--version'), problems = problemsOf(node, version, first)
    if (first.status === 0) { const { status, stdout, stderr } = start('--plain'); if (status !== 0 || !stdout || stderr) problems.push(`The list ended with ${status}: ${stderr}`) }
    console.log(problems.join('\n') || `Node ${node}: ${(first.stdout || first.stderr).trim()}`)
    process.exitCode = problems.length ? 1 : 0
  } finally { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }) }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const file = process.argv[2]
  if (!file || !existsSync(file)) { console.error('Usage: node scripts/try-npm-package.mjs <file.tgz>'); process.exitCode = 1 } else { checkAgainst(file, process.env.SUMS); tryIt(resolve(file)) }
}
