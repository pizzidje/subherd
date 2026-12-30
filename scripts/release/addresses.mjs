// Looks whether a commit shows somebody's e-mail address, which is public for good then: node scripts/release/addresses.mjs
// GitHub hides it when both settings are on that docs/releasing.md names, and gives an address that ends in noreply. Run it in the
// project, with its whole history. It never repeats an address.
//
// The owner's own address stops the tests, and so the release. That of somebody who helps is their own choice, and only a warning:
// a commit can't be changed any more, so an error would stop every later release too. What tells them apart is the way a commit got
// here. What the owner pushes has the owner as committer. A pull request is merged on GitHub, which is the committer then. And one
// from a branch of this repository can only be the owner's, while a helper's comes from a copy.
//
// Run by hand, before the repository is opened, it looks at every commit that is kept. All of them are the owner's then.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { start } from './project.mjs'

const HIDDEN = /@users\.noreply\.github\.com$|^noreply@github\.com$/i
const HOW = 'https://github.com/settings/emails has the switch, and the address to give git.'

/** Whether the branch of a pull request lies in this repository. A copy that was deleted has no name any more. */
const isFromHere = (env) => JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')).pull_request.head.repo?.full_name === env.GITHUB_REPOSITORY

/** Gives the short numbers of the commits: `wrong` for those that stop it, `shown` for those that are only said. */
export function addressProblems({ root, env }) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  if (git('rev-parse', '--is-shallow-repository') !== 'false') throw new Error('The history is not here. Fetch all of it first.')
  const isByHand = !env.GITHUB_EVENT_NAME, isPull = env.GITHUB_EVENT_NAME === 'pull_request', isOwn = isByHand || (isPull && isFromHere(env)), BEYOND_MAIN = ['--not', 'refs/remotes/origin/main']
  // GitHub tries a pull request as if it were merged. What main has is out already, so elsewhere only the rest counts. What came with
  // a merged pull request stands behind the merge, and the first parents pass it by.
  const which = isByHand ? ['HEAD', '--all'] : isPull ? ['HEAD^1..HEAD^2', ...BEYOND_MAIN] : ['--first-parent', 'HEAD', ...(env.GITHUB_REF === 'refs/heads/main' ? [] : BEYOND_MAIN)]
  const commits = git('log', '--abbrev=10', '--format=%h%x00%ae%x00%ce%x00%p', ...which).split('\n').filter(Boolean).map((line) => line.split('\0'))
  const wrong = [], shown = []
  for (const [id, author, committer, parents] of commits) {
    if (HIDDEN.test(author) && HIDDEN.test(committer)) continue
    // Whoever merges is the author of the merge.
    (isOwn || (!isPull && (!HIDDEN.test(committer) || parents.includes(' '))) ? wrong : shown).push(id)
  }
  return { wrong, shown }
}

await start(import.meta.filename, () => {
  const { wrong, shown } = addressProblems({ root: process.cwd(), env: process.env })
  if (shown.length) console.log(`::warning::These commits show an e-mail address of whoever wrote them, for everybody and for good: ${shown.join(', ')}. That is allowed. If it is yours and you want to hide it, ${HOW}`)
  if (wrong.length) console.log(`::error::These commits show the e-mail address of whoever put them here: ${wrong.join(', ')}. docs/releasing.md says what to do.`)
  if (!shown.length && !wrong.length) console.log('No commit shows an e-mail address.')
  return wrong.length ? 1 : 0
})
