// The sums by which one job knows the files of another. A job gives them as an output, which no other job can change, while a file
// that it hands on lies where every job of the run can put one. This also runs with Node 18, because the npm package is tried there.
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'

export const sumOf = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** Names with their sums, from what a job gave. Nothing at all is an error too: a file that nobody vouches for is no good. */
export function readSums(text) {
  let found
  try { found = JSON.parse(text) } catch { /* Said below. */ }
  const entries = found && typeof found === 'object' && !Array.isArray(found) ? Object.entries(found) : []
  if (!entries.length || !entries.every(([, sum]) => typeof sum === 'string' && /^[0-9a-f]{64}$/.test(sum))) throw new Error('There are no sums of the files.')
  return new Map(entries)
}

/** Fails unless this is the file with the sum that the job gave. Without a job there is nothing to compare with: `sums` is undefined. */
export function checkAgainst(file, sums) {
  if (sums === undefined) return
  const name = basename(file), wanted = readSums(sums).get(name)
  if (!wanted) throw new Error(`There is no sum for ${name}.`)
  if (wanted !== sumOf(file)) throw new Error(`${name} is not the file that was built.`)
}

/** Tells the next steps and jobs something, on GitHub. */
export const tell = (name, value) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`) }
