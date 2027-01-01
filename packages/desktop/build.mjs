// Builds the desktop app into dist: the screens with Vite, the rest with esbuild, and the add-on beside them.
import { realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { build as buildScreens } from 'vite'
import { copyAddon } from '../addon/copy.mjs'

const here = import.meta.dirname
const shared = {
  bundle: true, platform: 'node', target: 'node22', external: ['electron'], sourcemap: true, logLevel: 'warning',
  alias: { '@subherd/engine/browser': join(here, '../engine/src/browser.ts'), '@subherd/engine': join(here, '../engine/src/index.ts'), '@subherd/host': join(here, '../host/src') },
}

export async function buildDesktop(dist) {
  // Tests set this to something else, which would build a slower version for developers.
  process.env.NODE_ENV = 'production'
  await Promise.all([
    build({ ...shared, entryPoints: [join(here, 'src/main.ts'), join(here, 'src/engine-process.ts')], outdir: dist, format: 'esm' }),
    // A sandboxed preload script can't be an ES module.
    build({ ...shared, entryPoints: [join(here, 'src/preload.ts')], outfile: join(dist, 'preload.cjs'), format: 'cjs' }),
    buildScreens({ configFile: join(here, '../ui/vite.config.ts'), build: { outDir: join(dist, 'ui'), emptyOutDir: true }, logLevel: 'warn' }),
  ])
  await copyAddon(dist)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const dist = join(here, 'dist')
  rmSync(dist, { recursive: true, force: true })
  await buildDesktop(dist)
}
