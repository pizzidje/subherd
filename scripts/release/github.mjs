// Asks GitHub. Nothing here can change anything there.
import { execFileSync } from 'node:child_process'
import { isTrial, isVersion } from './project.mjs'

/** Gives a function that reads one address of GitHub's API. What isn't there is undefined, and anything else that goes wrong is an error. */
export function asker(key, fetching = fetch) {
  if (!key) throw new Error('GH_TOKEN is missing.')
  return async (path) => {
    const answer = await fetching(`https://api.github.com${path}`, { headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${key}`, 'x-github-api-version': '2022-11-28' }, redirect: 'error' })
    if (answer.status === 404) return undefined
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status} to ${path}.`)
    return answer.json()
  }
}

/** The releases, drafts too for those who may write. Older ones than the last hundred don't matter here. */
export async function releasesOf(repository, ask) {
  const releases = await ask(`/repos/${repository}/releases?per_page=100`)
  if (!Array.isArray(releases)) throw new Error('GitHub does not list the releases.')
  return releases
}

/** The versions that are out, from the tags of releases. What only tried the build was never out. */
export const publishedVersions = (releases) => releases.filter(({ draft, tag_name: tag }) => !draft && tag.startsWith('v') && isVersion(tag.slice(1)) && !isTrial(tag.slice(1))).map(({ tag_name: tag }) => tag.slice(1))

/** The commit at the tip of a branch, or undefined without such a branch. */
export const tipOf = async (repository, branch, ask) => (await ask(`/repos/${repository}/git/ref/heads/${branch}`))?.object?.sha

/** Whether GitHub finds the older commit among those that lead to the newer one, or both are the same. */
export const leadsTo = async (repository, older, newer, ask) => ['ahead', 'identical'].includes((await ask(`/repos/${repository}/compare/${older}...${newer}`))?.status)

/** Runs a program in sight of everybody, without a shell. */
export const run = (program, args) => { execFileSync(program, args, { stdio: ['ignore', 'inherit', 'inherit'] }) }
