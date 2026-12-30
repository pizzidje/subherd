import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** Folders that don't count, for a copy of the project that has some of its own. */
const { skipped = [] } = existsSync(join(import.meta.dirname, 'only-here.mjs')) ? await import('./only-here.mjs') : {}

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** What git would list, for a copy without git's own folder, such as a download from GitHub. Of .gitignore it understands plain names and paths, which is what is in it for folders. */
function walk(root) {
  const lines = isFile(join(root, '.gitignore')) ? readFileSync(join(root, '.gitignore'), 'utf8').split(/\r?\n/).filter((line) => line && !/^[#!]/.test(line)).map((line) => line.replace(/\/$/, '')) : []
  const isIgnored = (path, name) => name === '.git' || lines.some((line) => (line.includes('/') ? line === path : line.startsWith('*.') ? name.endsWith(line.slice(1)) : line === name))
  const inside = (folder) => readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name
    return isIgnored(path, entry.name) ? [] : entry.isDirectory() ? inside(path) : entry.isFile() ? [path] : []
  })
  return inside('')
}

/** The project's own files, new ones too, without what is built. */
export function filesOf(root) {
  const listed = isFile(join(root, '.git')) || statSync(join(root, '.git'), { throwIfNoEntry: false })
    ? execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1e8 }).split('\0')
    : walk(root)
  return [...new Set(listed)].filter((f) => f && !skipped.some((folder) => f.startsWith(folder)) && isFile(join(root, f))).sort()
}
