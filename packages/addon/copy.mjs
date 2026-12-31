import { writeFileSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { bundleApp, options } from '../terminal/bundle.mjs'

const here = import.meta.dirname

/** Puts all parts of the add-on that Claude Code needs into a folder, with the terminal app inside for `/subherd:open`. */
export async function buildParts(folder) {
  // Not cpSync: on Windows, the one of Node 22 leaves out folders without a word when a name on the way has a letter such as é.
  for (const part of ['.claude-plugin', 'hooks', 'skills', 'open.mjs']) await cp(join(here, part), join(folder, part), { recursive: true })
  const app = join(folder, 'app')
  await bundleApp(app)
  await build({ ...options, entryPoints: [join(here, '../host/src/open-dashboard.ts')], outfile: join(app, 'open.js'), target: 'node22' })
  // What the hooks run. A file of its own, because it starts often and has to be quick.
  await build({ ...options, entryPoints: [join(here, '../engine/src/note-hook-main.ts')], outfile: join(app, 'note.js'), target: 'node22' })
  // At the top of the add-on such a file would make Claude Code look for packages to install.
  writeFileSync(join(app, 'package.json'), '{ "type": "module" }\n')
}

/** Puts the add-on beside an app's built files. */
export const copyAddon = (dist) => buildParts(join(dist, 'addon'))
