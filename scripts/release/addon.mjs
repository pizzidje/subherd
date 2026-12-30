// Compares the add-on with the one of the last public release, and with the one on `main`: node scripts/release/addon.mjs
// Claude Code fetches an add-on again only when its version is another one. So the same number with another content would leave
// people with the old one, without a word. People get it from `main`, so a number that was there once is taken, release or not.
// It also says when the version of the apps or of the extension is not higher than all that are out. In the public project the folder plugin/ also has to be what the source makes.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, relative, sep } from 'node:path'
import { asker, publishedVersions, releasesOf, tipOf } from './github.mjs'
import { compareVersions, isPlainVersion, isTrial, isVersion, report, start, versionsOf } from './project.mjs'

const MANIFEST = '.claude-plugin/plugin.json'

/** The number that git gives to a file with this content. */
export const blobId = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
const differences = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((path) => a.get(path) !== b.get(path)).sort()
const idsOf = (files) => new Map([...files].map(([path, bytes]) => [path, blobId(bytes)]))

/** Where the add-on differs from the one at `ref` and people would not get it. `where` is how that place is called. */
async function problemsBeside({ built, folder, repository, ask }, where, ref) {
  const listed = await ask(`/repos/${repository}/git/trees/${encodeURIComponent(ref)}?recursive=1`)
  if (!listed || listed.truncated !== false) throw new Error(`GitHub does not list the files of ${where}.`)
  const old = new Map(listed.tree.filter(({ path, type }) => type === 'blob' && path.startsWith(`${folder}/`)).map(({ path, sha }) => [path.slice(folder.length + 1), sha]))
  // Nobody can have the add-on from there.
  if (!old.has(MANIFEST)) return []
  const changed = differences(old, idsOf(built)), { version } = JSON.parse(built.get(MANIFEST).toString('utf8'))
  if (!changed.length) return []
  const answer = await ask(`/repos/${repository}/git/blobs/${old.get(MANIFEST)}`), before = JSON.parse(Buffer.from(answer.content, 'base64').toString('utf8')).version
  if (isVersion(before) && isVersion(version) && compareVersions(version, before) > 0) return []
  return [`The add-on is not the one of ${where}, so its version has to be higher than ${before}, or Claude Code would never fetch it. It is ${version}: ${changed.join(', ')}.`]
}

const highest = (versions) => versions.sort(compareVersions).at(-1)

/** `built` holds the bytes of each file by its path, `folder` is where the project has the add-on, and `extension` is the version of that. A public project has a `main`. */
export async function addonProblems({ built, folder, extension, repository, tag, isPublic, ask }) {
  // What only tries the build goes to nobody, and its number is the lowest there is.
  if (isTrial(tag.slice(1))) return []
  const out = (await releasesOf(repository, ask)).filter((one) => one.tag_name !== tag && publishedVersions([one]).length), [last] = out.toSorted((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
  const top = highest(publishedVersions(out)), topExtension = highest(out.flatMap(({ assets }) => assets ?? []).map(({ name }) => /^subherd-(.+)\.vsix$/.exec(name)?.[1]).filter(isPlainVersion)), main = await tipOf(repository, 'main', ask), place = { built, folder, repository, ask }
  return [
    ...(top && compareVersions(tag.slice(1), top) <= 0 ? [`${tag.slice(1)} is not higher than ${top}, which is out.`] : []),
    ...(topExtension && compareVersions(extension, topExtension) <= 0 ? [`The extension ${extension} is not higher than ${topExtension}, which is out. No store takes a number twice.`] : []),
    ...(last ? await problemsBeside(place, last.tag_name, last.tag_name) : []), ...(main ? await problemsBeside(place, 'main', main) : isPublic ? ['There is no branch main, so nobody can say which add-on people have.'] : []),
  ]
}

const filesIn = (folder) => new Map(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).map((file) => [relative(folder, file).split(sep).join('/'), readFileSync(file)]))

/** Where the committed add-on is not the built one. Only the public project has it, because it is made with the export. */
export function committedProblems(root, folder, built, isPublic) {
  if (!existsSync(join(root, folder))) return isPublic ? [`There is no ${folder}/, from which people get the add-on.`] : []
  const changed = differences(idsOf(filesIn(join(root, folder))), idsOf(built))
  return changed.length ? [`${folder}/ is not what the source makes: ${changed.join(', ')}.`] : []
}

await start(import.meta.filename, async () => {
  const { buildPlugin } = await import('../../packages/addon/build.mjs'), root = join(import.meta.dirname, '../..'), out = mkdtempSync(join(tmpdir(), 'addon-')), versions = versionsOf(root)
  try {
    await buildPlugin({ out })
    const built = filesIn(out), folder = posix.normalize(JSON.parse(readFileSync(join(root, '.claude-plugin/marketplace.json'), 'utf8')).plugins[0].source), repository = process.env.GITHUB_REPOSITORY, isPublic = repository === versions.repository
    return report([
      ...committedProblems(root, folder, built, isPublic),
      ...await addonProblems({ built, folder, extension: versions.extension, repository, isPublic, tag: process.env.GITHUB_REF_NAME, ask: asker(process.env.GH_TOKEN) }),
    ], 'The add-on and the extension can follow what is out.')
  } finally { rmSync(out, { recursive: true, force: true, maxRetries: 5 }) }
})
