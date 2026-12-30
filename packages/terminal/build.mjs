// Builds the terminal app and the preview into dist, with the add-on beside them.
import { realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { copyAddon } from '../addon/copy.mjs'
import { bundleApp, options } from './bundle.mjs'

const here = import.meta.dirname

/** What gets published. */
export async function buildApp(dist) {
  await bundleApp(dist)
  await copyAddon(dist)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const dist = join(here, 'dist')
  rmSync(dist, { recursive: true, force: true })
  await buildApp(dist)
  await build({ ...options, entryPoints: [join(here, 'preview.ts')], outfile: join(dist, 'preview.js'), target: 'node22' })
}
