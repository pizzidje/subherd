// Makes the .vsix for both stores: npm run package:vscode. It is packed from a temporary folder, which is removed again:
// the manifest there is not private, and its name, subherd, is the name of the terminal app on npm. A `npm publish` in a
// folder that stayed would put the extension there, for good. The folder also takes the files about rights and changes.
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createVSIX } from '@vscode/vsce'
import * as esbuild from 'esbuild'
import { buildExtension } from './build.mjs'

const here = import.meta.dirname, root = join(here, '../..')
/** They are at the root of the project, for all versions of the app. */
const FROM_ROOT = ['LICENSE', 'THIRD-PARTY.md', 'CHANGELOG.md']
const ICONS = ['icon.png', 'icon.svg']

const manifest = () => JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))

/** Packs the extension into `vsix`, and gives the files that `from` doesn't have. */
export async function makePackage({ from = root, vsix = join(here, `${manifest().name}-${manifest().version}.vsix`) } = {}) {
  const { name } = manifest(), beside = dirname(resolve(vsix))
  // One of an earlier build must not pass for this one, when this one fails or has another version.
  if (existsSync(beside)) for (const old of readdirSync(beside)) if (old.startsWith(`${name}-`) && old.endsWith('.vsix')) rmSync(join(beside, old))
  const out = mkdtempSync(join(tmpdir(), `${name}-package-`))
  const remove = () => rmSync(out, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  // After Ctrl+C or a stopped script no `finally` runs. esbuild is a program of its own, which must not write on.
  const stop = (signal) => { void esbuild.stop(); remove(); unlisten(); process.kill(process.pid, signal) }
  const unlisten = () => { for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, stop) }
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop)
  try {
    await buildExtension(join(out, 'dist'))
    // The pictures and documents are not in the package: the store shows those of the public repository, under the address
    // that vsce puts in front of a path from the root of the project.
    writeFileSync(join(out, 'README.md'), readFileSync(join(here, 'README.md'), 'utf8').replaceAll('](../../', ']('))
    for (const file of ICONS) cpSync(join(here, file), join(out, file))
    const present = FROM_ROOT.filter((file) => existsSync(join(from, file)))
    for (const file of present) cpSync(join(from, file), join(out, file))
    // Nothing to run and nothing to install with it. vsce takes the README by itself.
    const { private: _, files: __, scripts: ___, devDependencies: ____, dependencies: _____, ...rest } = manifest()
    writeFileSync(join(out, 'package.json'), `${JSON.stringify({ ...rest, files: ['dist', ...ICONS, ...present] }, null, 2)}\n`)
    await createVSIX({ cwd: out, packagePath: resolve(vsix), dependencies: false, skipLicense: !present.includes('LICENSE') })
    return FROM_ROOT.filter((file) => !present.includes(file))
  } finally {
    unlisten(); remove()
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const missing = await makePackage()
  if (missing.length) console.log(`Not in the .vsix yet, because the root of the project has no ${missing.join(' and no ')}.`)
}
