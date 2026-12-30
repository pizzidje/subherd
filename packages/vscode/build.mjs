// Builds the VS Code extension into dist, with the add-on beside it.
import { realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { copyAddon } from '../addon/copy.mjs'

const here = import.meta.dirname
const shared = {
  // What the built files say about their sources is then the same wherever the build is started from.
  absWorkingDir: join(here, '../..'),
  bundle: true, logLevel: 'warning', define: { 'process.env.NODE_ENV': '"production"' },
  alias: { '@subherd/engine/browser': join(here, '../engine/src/browser.ts'), '@subherd/engine': join(here, '../engine/src/index.ts'), '@subherd/host': join(here, '../host/src') },
}
const node = { ...shared, platform: 'node', target: 'node22' }

/** What gets published, but for the manifest, the page and the icons. */
export async function buildExtension(dist) {
  // All of them end before one that failed is reported, so that none writes into a folder that the caller has removed.
  const built = await Promise.allSettled([
    // VS Code loads extensions with `require`.
    build({ ...node, entryPoints: [join(here, 'src/extension.ts')], outfile: join(dist, 'extension.cjs'), format: 'cjs', external: ['vscode'] }),
    build({ ...node, entryPoints: [join(here, 'src/engine-process.ts')], outfile: join(dist, 'engine-process.mjs'), format: 'esm' }),
    build({ ...shared, entryPoints: [join(here, 'src/screens.tsx')], outdir: dist, format: 'iife', platform: 'browser', target: 'chrome134', jsx: 'automatic', minify: true }),
  ])
  const failed = built.find((one) => one.status === 'rejected')
  if (failed) throw failed.reason
  await copyAddon(dist)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(import.meta.filename)) {
  const dist = join(here, 'dist')
  rmSync(dist, { recursive: true, force: true })
  await buildExtension(dist)
}
