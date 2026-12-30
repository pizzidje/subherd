// Makes the package that keeps the name on npm until the first release: node scripts/release/placeholder.mjs <new folder>
// It holds a page that says what will come, and nothing to run. The owner uploads it by hand, see docs/releasing.md.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { start, TERMINAL } from './project.mjs'

export function placeholder(root, folder) {
  const { author = { name: 'Diego' }, repository } = JSON.parse(readFileSync(join(root, TERMINAL), 'utf8')), address = repository.url.replace(/^git\+|\.git$/g, '')
  // npm would add the number of that repository's last commit to the package, for everybody to see.
  for (let at = realpathSync(dirname(resolve(folder))); ; at = dirname(at)) { if (existsSync(join(at, '.git'))) throw new Error('The folder lies inside of a git repository. Choose another place, such as /tmp.'); if (dirname(at) === at) break }
  mkdirSync(folder)
  writeFileSync(join(folder, 'package.json'), `${JSON.stringify({ name: 'subherd', version: '0.0.1', description: 'A first page for Subherd, which will show what your Claude Code subagents are doing. Nothing to run yet.', license: 'MIT', author, repository }, null, 2)}\n`)
  writeFileSync(join(folder, 'README.md'), `# Subherd\n\nSubherd will show what your Claude Code subagents are doing, live in the terminal. This version holds nothing but this page, so there is nothing to run. The first real one comes to ${address}, and then here.\n\nSubherd is unofficial: it is not made by Anthropic.\n`)
}

await start(import.meta.filename, ([folder]) => {
  if (!folder) throw new Error('Usage: node scripts/release/placeholder.mjs <new folder>')
  placeholder(join(import.meta.dirname, '../..'), folder)
  console.log(`Read both files in ${folder}, then follow docs/releasing.md.`)
})
