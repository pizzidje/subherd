// Before the window tests: packs the extension and installs the .vsix, as a stranger gets it, into a folder of extensions
// that the VS Code of every test then uses. Once for all of them, because it takes a few seconds. TEST_VSIX names one that is
// packed already: a release tries the very file that goes to the stores, and SUMS says which one that is.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { checkAgainst } from '../../../scripts/release/sums.mjs'
import { makePackage } from '../package.mjs'
import { installExtension } from './open-vscode.js'

export default async function setup() {
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'vsix-'))), from = Date.now()
  const remove = () => rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  try {
    const given = process.env.TEST_VSIX, vsix = given ? resolve(given) : join(scratch, 'packed.vsix')
    if (given) checkAgainst(vsix, process.env.SUMS); else await makePackage({ vsix })
    const packed = Date.now()
    process.env.TEST_EXTENSION = installExtension(vsix, join(scratch, 'extensions'), join(scratch, 'installer'))
    console.log(`${given ? `Took ${vsix}` : `Packed the extension in ${packed - from} ms`} and installed it in ${Date.now() - packed} ms.`)
  } catch (error) { remove(); throw error }
  return remove
}
