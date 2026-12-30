// For the stores, after the owner has published a release:
//   node scripts/release/published.mjs check               fails unless this release is out, whole and no trial
//   node scripts/release/published.mjs npm|vsix <folder>   fetches the file for a store and checks its sum and where it was built
// The second one asks the first again, because a store can wait for its click for weeks. It also stops until `main` has the tag. It tells the next steps the file, and for
// npm the tag. Nothing is built here: what people get is what was tried.
import { join } from 'node:path'
import { checkSums, namesFor, npmFile, SUMS, vsixFile } from './files.mjs'
import { asker, leadsTo, publishedVersions, releasesOf, run, tipOf } from './github.mjs'
import { compareVersions, isPreview, isTrial, isVersion, report, start, versionsOf } from './project.mjs'
import { tell } from './sums.mjs'
import { tagProblems } from './tag.mjs'

const root = join(import.meta.dirname, '../..')
/**
 * The tag on npm, from the versions that are out. Whoever names none gets `latest`. So that is the newest finished version, and as long as
 * there is none, the newest early one: otherwise everybody would stay with the very first, because npm needs some `latest`.
 */
export function tagFor(version, out) {
  const finished = out.map((one) => one.replace(/^v/, '')).filter((one) => isVersion(one) && !isPreview(one) && !isTrial(one))
  // Whoever has a higher one must not get a lower one by its tag. A finished version goes before the early ones of the next.
  const above = isPreview(version) ? out.map((one) => one.replace(/^v/, '')).filter((one) => isVersion(one) && !isTrial(one)) : finished
  if (above.some((one) => compareVersions(one, version) > 0)) return 'older'
  return isPreview(version) && finished.length ? 'beta' : 'latest'
}

export async function releaseProblems({ root, env, ask }) {
  const { GITHUB_REF: ref, GITHUB_REF_NAME: tag, GITHUB_REPOSITORY: here } = env, versions = versionsOf(root)
  if (here !== versions.repository) return [`Only ${versions.repository} goes to the stores.`]
  if (ref !== `refs/tags/${tag}`) return ['This was not started by a tag.']
  const wrong = [...tagProblems(tag, root), ...(isTrial(versions.version) ? ['A trial goes to no store.'] : [])]
  if (wrong.length) return wrong
  const release = await ask(`/repos/${here}/releases/tags/${encodeURIComponent(tag)}`)
  if (!release || release.draft !== false || !release.published_at || release.tag_name !== tag) return [`There is no published release for ${tag}.`]
  const wanted = [...namesFor(versions), SUMS], found = release.assets.map(({ name }) => name), odd = [...wanted.filter((name) => !found.includes(name)), ...found.filter((name) => !wanted.includes(name))]
  return odd.length ? [`The release has not exactly the files that belong to it: ${odd.join(', ')}.`] : []
}

/** Gives the path of the file. */
export async function fetchFile(kind, { root, folder, env, ask, run }) {
  const problems = await releaseProblems({ root, env, ask }), versions = versionsOf(root)
  if (problems.length) throw new Error(problems.join('\n'))
  const { GITHUB_REF: ref, GITHUB_REF_NAME: tag, GITHUB_REPOSITORY: repository, GITHUB_SHA: commit } = env, name = { npm: npmFile, vsix: vsixFile }[kind](versions), file = join(folder, name)
  // People get the plugin from there. A store that is ahead of it would offer an app whose plugin nobody can have yet.
  const main = await tipOf(repository, 'main', ask)
  if (!main || !await leadsTo(repository, commit, main, ask)) throw new Error('Move main to the tag first.')
  run('gh', ['release', 'download', tag, '--repo', repository, '--dir', folder, '--pattern', name, '--pattern', SUMS])
  checkSums(folder, [name])
  // Whoever can exchange a file in the release can exchange its sum too. This is signed by the run that built it, from this commit.
  run('gh', ['attestation', 'verify', file, '--repo', repository, '--signer-workflow', `${repository}/.github/workflows/release.yml`, '--source-ref', ref, '--source-digest', commit, '--deny-self-hosted-runners'])
  return file
}

await start(import.meta.filename, async ([what, folder]) => {
  if (!(what === 'check' && !folder) && !(['npm', 'vsix'].includes(what) && folder)) throw new Error('Usage: node scripts/release/published.mjs check | npm <folder> | vsix <folder>')
  const { env } = process, ask = asker(env.GH_TOKEN)
  if (what === 'check') return report(await releaseProblems({ root, env, ask }), `${env.GITHUB_REF_NAME} is published.`)
  const file = await fetchFile(what, { root, folder, env, ask, run })
  tell('file', file); tell('tag', tagFor(versionsOf(root).version, publishedVersions(await releasesOf(env.GITHUB_REPOSITORY, ask))))
})
