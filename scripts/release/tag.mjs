// Says whether the tag that started a release is the version in every manifest: node scripts/release/tag.mjs
// GitHub gives the tag in GITHUB_REF_NAME.
import { join } from 'node:path'
import { EXTENSION, isTrial, isVersion, manifestsOf, report, start } from './project.mjs'

export function tagProblems(tag, root) {
  // A tag may hold almost any sign, so one that is no version is not repeated.
  if (typeof tag !== 'string' || !tag.startsWith('v') || !isVersion(tag.slice(1))) return ['The tag is no v with a version after it.']
  return [...manifestsOf(root)].filter(([file, { version }]) => file !== EXTENSION && version !== tag.slice(1)).map(([file, { version }]) => `The tag is ${tag}, but ${file} has the version ${version}.`)
}

await start(import.meta.filename, () => {
  const tag = process.env.GITHUB_REF_NAME
  return report(tagProblems(tag, join(import.meta.dirname, '../..')), `This is ${tag}${isTrial(String(tag).slice(1)) ? ', a trial that goes to no store' : ''}.`)
})
