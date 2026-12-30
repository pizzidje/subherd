// Makes the folder that goes to npm, package/ beside this file: npm run package:terminal. `npm pack` and `npm publish` are
// run in that folder. The workspace itself is never published, because npm allows its name, subherd, only once here.
import { cpSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { transform } from 'esbuild'
import { buildApp } from './build.mjs'

const here = import.meta.dirname, root = join(here, '../..')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
/** They are at the root of the project, for all versions of the app. */
const ABOUT_RIGHTS = ['LICENSE', 'THIRD-PARTY.md']

async function appId() {
  const { code } = await transform(readFileSync(join(root, 'packages/engine/src/brand.ts'), 'utf8'), { loader: 'ts', format: 'esm' })
  return (await import(`data:text/javascript,${encodeURIComponent(code)}`)).APP_ID
}

/**
 * Builds the package into `out`, which is emptied first, and gives the files about rights that `from` doesn't have. The
 * licence, the author and the addresses of the project come from the workspace's manifest, once it has them.
 */
export async function makePackage({ out = join(here, 'package'), from = root, manifest = json(join(here, 'package.json')) } = {}) {
  rmSync(out, { recursive: true, force: true })
  await buildApp(join(out, 'dist'))
  cpSync(join(here, 'README.md'), join(out, 'README.md'))
  const missing = ABOUT_RIGHTS.filter((file) => !existsSync(join(from, file)))
  for (const file of ABOUT_RIGHTS) if (!missing.includes(file)) cpSync(join(from, file), join(out, file))
  const name = await appId(), { version, description, license, author, repository, homepage } = manifest
  // What isn't known is left out by JSON itself.
  writeFileSync(join(out, 'package.json'), `${JSON.stringify({
    name, version, description, license, author, repository, homepage, type: 'module',
    bin: { [name]: 'dist/main.js' }, engines: json(join(root, 'package.json')).engines, files: ['dist', 'README.md', ...ABOUT_RIGHTS],
  }, null, 2)}\n`)
  return missing
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const missing = await makePackage()
  if (missing.length) console.log(`Not in the package yet, because the root of the project has no ${missing.join(' and no ')}.`)
}
