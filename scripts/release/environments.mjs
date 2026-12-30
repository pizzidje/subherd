// Says whether these environments wait for somebody's click: node scripts/release/environments.mjs <name...>
// GitHub makes an environment that a workflow names and nobody has set up, without any protection. So this is asked first.
import { join } from 'node:path'
import { asker } from './github.mjs'
import { report, start, versionsOf } from './project.mjs'

export async function environmentProblems(names, { repository, ask }) {
  const problems = []
  for (const name of names) {
    const place = `/repos/${repository}/environments/${encodeURIComponent(name)}`, found = await ask(place)
    if (!found) { problems.push(`The environment ${name} does not exist.`); continue }
    if (!found.protection_rules?.some(({ type, reviewers }) => type === 'required_reviewers' && reviewers?.length)) problems.push(`The environment ${name} asks nobody before it starts.`)
    // GitHub leaves this on in a new environment. Whoever has the owner's key could then start the job without the click.
    if (found.can_admins_bypass !== false) problems.push(`In the environment ${name} administrators can go around the click.`)
    const allowed = found.deployment_branch_policy?.custom_branch_policies ? (await ask(`${place}/deployment-branch-policies`))?.branch_policies ?? [] : []
    if (!allowed.length || !allowed.every((one) => one.type === 'tag' && one.name.startsWith('v'))) problems.push(`The environment ${name} is open to more than tags that begin with v.`)
  }
  return problems
}

await start(import.meta.filename, async (names) => {
  const repository = process.env.GITHUB_REPOSITORY, isPublic = repository === versionsOf(join(import.meta.dirname, '../..')).repository
  if (!names.length) throw new Error('Usage: node scripts/release/environments.mjs <name...>')
  // A private project on GitHub's free plan can't have them. It has no keys either, and nothing goes from there to a store.
  if (!isPublic) { console.log('This is not the public project, so there is nothing to protect.'); return 0 }
  return report(await environmentProblems(names, { repository, ask: asker(process.env.GH_TOKEN) }), `Protected: ${names.join(', ')}.`)
})
