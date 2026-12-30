// Bundles the terminal app: a small first file and, beside it, one file with everything else in it. Apart from build.mjs, so
// that the add-on, which has the app inside, can use it too.
import { chmodSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'

const here = import.meta.dirname
export const options = {
  // What the built files say about their sources is then the same wherever the build is started from.
  absWorkingDir: join(here, '../..'),
  bundle: true, platform: 'node', format: 'esm', logLevel: 'warning',
  alias: { '@subherd/engine/browser': join(here, '../engine/src/browser.ts'), '@subherd/engine': join(here, '../engine/src/index.ts'), '@subherd/host': join(here, '../host/src') },
}

/** Puts main.js and start.js into `dist`. */
export async function bundleApp(dist) {
  // Old enough a target for the first file to reach even a Node that is too old for the app.
  await build({ ...options, entryPoints: [join(here, 'src/main.ts')], outfile: join(dist, 'main.js'), target: 'node12.20', external: ['./start.js'] })
  await build({ ...options, entryPoints: [join(here, 'src/start.ts')], outfile: join(dist, 'start.js'), target: 'node22' })
  chmodSync(join(dist, 'main.js'), 0o755)
}
