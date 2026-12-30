// Makes the draft of a release: node scripts/release/draft.mjs <folder with the files and SHA256SUMS>
// It is always a draft. Only the owner publishes it, by hand on GitHub, and nothing here knows how to. SIGNED says "yes" when the
// Mac app is signed, which only a trial may lack, and SUMS holds the sums of all files. A draft that did not get all of them is removed again, so none is there to
// be published by mistake.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { checkFiles, checkSums, namesFor, SUMS } from './files.mjs'
import { asker, publishedVersions, releasesOf, run } from './github.mjs'
import { notesFor } from './notes.mjs'
import { isPreview, isTrial, start, versionsOf } from './project.mjs'
import { tagFor } from './published.mjs'
import { readSums } from './sums.mjs'

/** The commit at a tag. One with a text of its own is an object between the two. */
async function commitOf(repository, tag, ask) {
  let { object } = (await ask(`/repos/${repository}/git/ref/tags/${encodeURIComponent(tag)}`)) ?? {}
  if (object?.type === 'tag') ({ object } = (await ask(`/repos/${repository}/git/tags/${object.sha}`)) ?? {})
  return object?.type === 'commit' ? object.sha : undefined
}

/** Whether GitHub has each of these files whole. It says the sum of what it got. */
const isWhole = ({ assets = [] }, sums) => assets.length === sums.size && assets.every(({ name, state, digest }) => state === 'uploaded' && sums.has(name) && digest === `sha256:${sums.get(name)}`)

/** `sums` is what the job before gave. `notesFor` gets the tag that this version will have on npm. */
export async function makeDraft({ version, extension, repository, isSigned, tag, commit, folder, sums, notesFor, ask, run, pause = () => wait(3_000) }) {
  if (!isSigned && !isTrial(version)) throw new Error('The Mac app is not signed and checked by Apple. Only a trial may go without that.')
  const names = namesFor({ version, extension }), releases = await releasesOf(repository, ask), there = releases.find((one) => one.tag_name === tag)
  if (there) throw new Error(there.draft ? `There is a draft for ${tag} already. Delete it first.` : `${tag} is published already.`)
  // Somebody may have moved the tag while this waited for its click.
  if (!commit || await commitOf(repository, tag, ask) !== commit) throw new Error(`${tag} is at another commit now.`)
  checkFiles(folder, [...names, SUMS], sums); checkSums(folder, names)
  const find = async () => (await releasesOf(repository, ask)).find((one) => one.tag_name === tag && one.draft === true), wanted = readSums(sums)
  let made, failure
  try {
    run('gh', ['release', 'create', tag, '--repo', repository, '--draft', '--verify-tag', '--title', `Subherd ${version}`, '--notes', notesFor(tagFor(version, publishedVersions(releases))), ...(isPreview(version) ? ['--prerelease'] : []), ...[...names, SUMS].map((name) => join(folder, name))])
  } catch (error) { failure = error }
  // GitHub can take a moment to show what it got.
  for (let i = 0; i < 5; i++) {
    made = await find()
    if (failure ? made : made && isWhole(made, wanted)) break
    await pause()
  }
  if (!failure && made && isWhole(made, wanted)) return
  if (!made) throw failure ?? new Error('GitHub does not show the draft.')
  run('gh', ['api', '--method', 'DELETE', `repos/${repository}/releases/${made.id}`])
  throw new Error(`The draft was not whole, so it was removed.${failure ? ` ${failure.message}` : ''}`)
}

await start(import.meta.filename, async ([folder]) => {
  if (!folder) throw new Error('Usage: node scripts/release/draft.mjs <folder>')
  const root = join(import.meta.dirname, '../..'), versions = versionsOf(root), changelog = join(root, 'CHANGELOG.md'), { GITHUB_REF_NAME: tag, GITHUB_REPOSITORY: repository, GITHUB_SHA: commit, GH_TOKEN, SIGNED, SUMS: sums } = process.env, isSigned = SIGNED === 'yes'
  // The notes name the public project, and the draft is made where this runs.
  const notes = (npmTag) => notesFor({ ...versions, isSigned, changes: existsSync(changelog) ? readFileSync(changelog, 'utf8') : undefined, npmTag })
  await makeDraft({ ...versions, repository, isSigned, tag, commit, folder, sums, notesFor: notes, ask: asker(GH_TOKEN), run })
  console.log(`The draft for ${tag} is there, with all of its files.`)
})
