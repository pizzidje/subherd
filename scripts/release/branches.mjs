// Says whether a release can be made from this commit: node scripts/release/branches.mjs
// People get the add-on from `main` as it is, at any time. So `main` holds only what is released: work and tags are on `next`, and the
// owner moves `main` forward to a tag once its release is out. A tag from anywhere else would leave the two apart.
import { join } from 'node:path'
import { asker, leadsTo, tipOf } from './github.mjs'
import { isTrial, report, start, versionsOf } from './project.mjs'

export async function branchProblems({ repository, commit, tag, ask }) {
  if (isTrial(tag.slice(1))) return ['A trial is only for a private copy of the project.']
  const main = await tipOf(repository, 'main', ask), next = await tipOf(repository, 'next', ask)
  // Both have to be there. An answer without them says nothing about what people have.
  const missing = Object.entries({ main, next }).filter(([, tip]) => !tip).map(([name]) => `There is no branch ${name}.`)
  if (missing.length) return missing
  return [
    ...(await leadsTo(repository, main, commit, ask) ? [] : ['main holds something that this tag does not have, so it could not be moved forward to it.']),
    ...(await leadsTo(repository, commit, next, ask) ? [] : ['The tagged commit is not on next.']),
  ]
}

await start(import.meta.filename, async () => {
  const { GITHUB_REPOSITORY: repository, GITHUB_SHA: commit, GITHUB_REF_NAME: tag, GH_TOKEN } = process.env
  if (repository !== versionsOf(join(import.meta.dirname, '../..')).repository) { console.log('This is not the public project, so nobody gets anything from its branches.'); return 0 }
  if (!commit || !tag) throw new Error('GITHUB_SHA or GITHUB_REF_NAME is missing.')
  return report(await branchProblems({ repository, commit, tag, ask: asker(GH_TOKEN) }), 'The tag is on next, and main can be moved forward to it.')
})
