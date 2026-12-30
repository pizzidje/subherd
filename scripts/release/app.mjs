// Hands the built desktop app from the job that builds it to the one with the certificate, which builds nothing:
//   node scripts/release/app.mjs give <file>   puts packages/desktop/dist into one file, and gives its sum as an output
//   node scripts/release/app.mjs take <file>   puts it back, when the file has the sum in SUM
// This needs Node alone, so nothing from npm has to be there before the file is checked.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { start } from './project.mjs'
import { sumOf, tell } from './sums.mjs'

const DIST = join(import.meta.dirname, '../../packages/desktop/dist')
/** Only names one below the other, on every system. */
const staysInside = (path) => typeof path === 'string' && !/[\\:\0]/.test(path) && path.split('/').every((part) => !['', '.', '..'].includes(part))

/** Gives the sum of the file. The maps stay out, because people don't get them either. */
export function giveApp(dist, file) {
  const all = readdirSync(dist, { recursive: true, withFileTypes: true }), odd = all.find((e) => !e.isFile() && !e.isDirectory())
  // A link leads somewhere that the other job doesn't have, so the app would lack something there.
  if (odd) throw new Error(`${odd.name} is no ordinary file.`)
  const files = all.filter((e) => e.isFile() && !e.name.endsWith('.map')).map((e) => join(e.parentPath, e.name)).sort()
  if (!files.length) throw new Error('There is nothing to hand on yet. Run: npm run build')
  writeFileSync(file, JSON.stringify(files.map((path) => [relative(dist, path).split(sep).join('/'), readFileSync(path).toString('base64'), (statSync(path).mode & 0o100) !== 0])))
  return sumOf(file)
}

export function takeApp(file, dist, sum) {
  const bytes = readFileSync(file)
  // What is checked is what is read below, and not a second reading of the file.
  if (!sum || createHash('sha256').update(bytes).digest('hex') !== sum) throw new Error(`${basename(file)} is not the file that was built.`)
  const files = JSON.parse(bytes.toString('utf8'))
  if (!files.every(([path]) => staysInside(path))) throw new Error(`${basename(file)} holds a path that leads out.`)
  if (existsSync(dist)) throw new Error('There is a built app already.')
  // It gets its name when it is whole: half an app would look like one.
  const unfinished = `${dist}-unfinished`
  mkdirSync(dirname(dist), { recursive: true }); mkdirSync(unfinished)
  try {
    for (const [path, content, isProgram] of files) {
      const place = join(unfinished, path)
      mkdirSync(dirname(place), { recursive: true }); writeFileSync(place, Buffer.from(content, 'base64'), { flag: 'wx' }); chmodSync(place, isProgram ? 0o755 : 0o644)
    }
    renameSync(unfinished, dist)
  } catch (error) { rmSync(unfinished, { recursive: true, force: true, maxRetries: 5 }); throw error }
}

await start(import.meta.filename, ([what, file]) => {
  if (!['give', 'take'].includes(what) || !file) throw new Error('Usage: node scripts/release/app.mjs give|take <file>')
  if (what === 'take') { takeApp(file, DIST, process.env.SUM); console.log('This is the app that was built.'); return }
  const sum = giveApp(DIST, file); tell('sum', sum); console.log(`${sum}  ${basename(file)}`)
})
