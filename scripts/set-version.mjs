// Sets the version everywhere: node scripts/set-version.mjs <version> <version of the extension>
// The extension has one of its own, because the Marketplace takes three numbers and no suffix. The files stay as they are written.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXTENSION, isPlainVersion, isVersion, manifestsOf, start } from './release/project.mjs'

const LOCK = 'package-lock.json', KINDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const escaped = (text) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')

export function setVersion(root, version, extension) {
  if (!isVersion(version) || !isPlainVersion(extension)) throw new Error('Usage: node scripts/set-version.mjs <version, such as 1.0.0-beta.1> <version of the extension, such as 0.9.0>')
  const manifests = manifestsOf(root), names = [...manifests].filter(([file]) => file !== EXTENSION).map(([, { name }]) => name).filter((name) => name?.startsWith('@'))
  for (const [file] of manifests) {
    const next = file === EXTENSION ? extension : version
    let text = readFileSync(join(root, file), 'utf8').replace(/("version":\s*)"[^"]*"/, (_, before) => `${before}"${next}"`)
    // The packages here ask for each other by the exact version.
    for (const name of names) text = text.replace(new RegExp(`("${escaped(name)}":\\s*)"[^"]*"`, 'g'), (_, before) => `${before}"${version}"`)
    writeFileSync(join(root, file), text)
  }
  if (!existsSync(join(root, LOCK))) return
  const lock = JSON.parse(readFileSync(join(root, LOCK), 'utf8'))
  for (const file of manifests.keys()) {
    const entry = lock.packages[file.replace(/\/package\.json$/, '')]
    if (!entry) continue
    entry.version = file === EXTENSION ? extension : version
    for (const kind of KINDS) for (const name of names) if (entry[kind]?.[name]) entry[kind][name] = version
  }
  writeFileSync(join(root, LOCK), `${JSON.stringify(lock, null, 2)}\n`)
}

await start(import.meta.filename, ([version, extension]) => { setVersion(join(import.meta.dirname, '..'), version, extension); console.log(`Version ${version}, and ${extension} for the extension.`) })
