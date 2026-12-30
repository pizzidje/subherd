// Makes the finished plugin for Claude Code, dist/plugin/ at the root: npm run package:plugin. Claude Code builds nothing, so
// everything is in it.
import { cpSync, existsSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { isAbsolute, join, normalize, sep } from 'node:path'
import { buildParts } from './copy.mjs'

const here = import.meta.dirname, root = join(here, '../..')
/** They are at the root of the project, for all versions of the app. */
const ABOUT_RIGHTS = ['LICENSE', 'THIRD-PARTY.md']

/** Builds the plugin into `out`, which is emptied first, and gives the files about rights that `from` doesn't have. */
export async function buildPlugin({ out = join(root, 'dist/plugin'), from = root } = {}) {
  rmSync(out, { recursive: true, force: true })
  await buildParts(out)
  cpSync(join(here, 'README.md'), join(out, 'README.md'))
  // Claude Code's directory of plugins shows it. The desktop app has the one original.
  cpSync(join(root, 'packages/desktop/icons/icon.png'), join(out, '.claude-plugin/icon.png'))
  const missing = ABOUT_RIGHTS.filter((file) => !existsSync(join(from, file)))
  for (const file of ABOUT_RIGHTS) if (!missing.includes(file)) cpSync(join(from, file), join(out, file))
  return missing
}

/** For the export: builds the plugin into the folder of `repository` that its .claude-plugin/marketplace.json points to. */
export async function exportPlugin(repository, { from = root } = {}) {
  const { source } = JSON.parse(readFileSync(join(repository, '.claude-plugin/marketplace.json'), 'utf8')).plugins[0]
  // That folder is emptied, so it must be one of its own inside the repository.
  const folder = normalize(source)
  if (!source.startsWith('./') || isAbsolute(folder) || folder.split(sep)[0] === '..' || ['.', `.${sep}`].includes(folder)) throw new Error(`The marketplace file has to name a folder of its own, not ${source}`)
  return buildPlugin({ out: join(repository, folder), from })
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const missing = await buildPlugin()
  if (missing.length) console.log(`Not in the plugin yet, because the root of the project has no ${missing.join(' and no ')}.`)
}
