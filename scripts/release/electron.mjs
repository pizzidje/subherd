// Fetches Electron for both kinds of Mac, for the job with the certificate: node scripts/release/electron.mjs
// Electron's package has a program for this, but with it a package would run before the certificate is used. This one is Node alone. The
// sums come with the package, whose own sum is in package-lock.json. packages/desktop/package.mjs finds what this unpacks.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { start } from './project.mjs'

/** Gives the .zip, or fails when it is not the one that Electron's package in `folder` names. */
export async function electronFor(arch, { folder, fetching = fetch }) {
  const read = (name) => JSON.parse(readFileSync(join(folder, name), 'utf8')), { version } = read('package.json'), name = `electron-v${version}-darwin-${arch}.zip`, wanted = read('checksums.json')[name]
  if (!wanted) throw new Error(`Electron's package names no sum for ${name}.`)
  const answer = await fetching(`https://github.com/electron/electron/releases/download/v${version}/${name}`)
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${name}.`)
  const bytes = Buffer.from(await answer.arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== wanted) throw new Error(`${name} is not the one that Electron's package names.`)
  return bytes
}

await start(import.meta.filename, async () => {
  const folder = join(import.meta.dirname, '../../node_modules/electron'), scratch = mkdtempSync(join(tmpdir(), 'electron-'))
  if (process.platform !== 'darwin') throw new Error('This is for a Mac. Elsewhere: node node_modules/electron/install.js')
  try {
    for (const arch of ['arm64', 'x64']) {
      const zip = join(scratch, `${arch}.zip`), place = join(folder, arch === process.arch ? 'dist' : `dist-${arch}`)
      writeFileSync(zip, await electronFor(arch, { folder })); rmSync(place, { recursive: true, force: true })
      // The frameworks in it hold links, which this keeps.
      execFileSync('/usr/bin/ditto', ['-x', '-k', zip, place]); console.log(`Electron for ${arch} is there.`)
    }
  } finally { rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }) }
})
