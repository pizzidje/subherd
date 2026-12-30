import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'

const root = join(import.meta.dirname, '../../..'), builder = join(root, 'packages/addon/build.mjs')
const contents = (folder: string) => Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort().map((path) => [path.slice(folder.length + 1).replaceAll('\\', '/'), readFileSync(path, 'base64')]))

// Claude Code installs plugin/ as it is, so a change of the code reaches nobody until it is built again. Only the public
// repository has that folder: in the other one there is nothing to compare.
test.skipIf(!existsSync(join(root, 'plugin')))('the plugin in plugin/ is the one that this code makes', async () => {
  const out = mkdtempSync(join(tmpdir(), 'fresh-'))
  try {
    const { buildPlugin } = await import(pathToFileURL(builder).href); expect(await buildPlugin({ out })).toEqual([])
    const fresh = contents(out), there = contents(join(root, 'plugin')); expect(Object.keys(there)).toEqual(Object.keys(fresh))
    expect(Object.keys(fresh).filter((path) => fresh[path] !== there[path]), 'build it again: npm run package:plugin, and copy dist/plugin to plugin').toEqual([])
  } finally { rmSync(out, { recursive: true, force: true, maxRetries: 5 }) }
}, 60_000)
