// The files of a release and their sums:
//   node scripts/release/files.mjs give <part> <folder>      gives the sums of what a job built, as an output. A part is mac, windows, linux or packages
//   node scripts/release/files.mjs collect <parts> <folder>  puts the release together from a folder for each part
// Any job of a run can hand on files under any name. So the second one takes only the files that this version has, each from the job that
// builds it, and compares each with the sum in MAC, WINDOWS, LINUX or PACKAGES. Then it writes SHA256SUMS, and gives the sums of all.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { start, versionsOf } from './project.mjs'
import { readSums, sumOf, tell } from './sums.mjs'

export const SUMS = 'SHA256SUMS'

export const npmFile = ({ version }) => `subherd-${version}.tgz`
export const vsixFile = ({ extension }) => `subherd-${extension}.vsix`
/** What each job builds, under the names that the builds give. */
const partsFor = ({ version, extension }) => {
  const app = (...ends) => ends.map((end) => `Subherd-${version}-${end}`)
  return { linux: app('linux-amd64.deb'), mac: app('mac-arm64.dmg', 'mac-x64.dmg'), windows: app('windows-x64.exe'), packages: [vsixFile({ extension }), npmFile({ version })] }
}
/** Everything that people can download. */
export const namesFor = (versions) => Object.values(partsFor(versions)).flat()

export const sumsOf = (folder, names) => Object.fromEntries(names.map((name) => [name, sumOf(join(folder, name))]))
/** What is missing from a folder, or too much in it. */
const oddIn = (folder, names) => { const there = existsSync(folder) ? readdirSync(folder) : []; return [...names.filter((name) => !there.includes(name)).map((name) => `${name} is missing.`), ...there.filter((name) => !names.includes(name)).map((name) => `${name} does not belong here.`)] }
const demand = (problems) => { if (problems.length) throw new Error(problems.join('\n')) }

/** Fails unless the folder holds exactly these files, each with the sum that a job gave. */
export function checkFiles(folder, names, text) {
  const sums = readSums(text)
  demand([...oddIn(folder, names), ...names.filter((name) => !sums.has(name)).map((name) => `There is no sum for ${name}.`), ...[...sums.keys()].filter((name) => !names.includes(name)).map((name) => `There is a sum for ${name}, which does not belong here.`)])
  demand(names.filter((name) => sums.get(name) !== sumOf(join(folder, name))).map((name) => `${name} is not the file that was built.`))
}

/** Gives the sums of all files, SHA256SUMS too. `env` holds those of each job. */
export function collect(from, into, versions, env) {
  const parts = Object.entries(partsFor(versions))
  demand(existsSync(from) ? readdirSync(from).filter((name) => !parts.some(([part]) => part === name)).map((name) => `${name} does not belong here.`) : [`${from} is missing.`])
  for (const [part, names] of parts) checkFiles(join(from, part), names, env[part.toUpperCase()])
  mkdirSync(into)
  for (const [part, names] of parts) for (const name of names) copyFileSync(join(from, part, name), join(into, name))
  const names = namesFor(versions); writeSums(into, names)
  return sumsOf(into, [...names, SUMS])
}

export function writeSums(folder, names) {
  demand([...oddIn(folder, names), ...names.filter((name) => existsSync(join(folder, name)) && statSync(join(folder, name)).size === 0).map((name) => `${name} is empty.`)])
  writeFileSync(join(folder, SUMS), names.map((name) => `${sumOf(join(folder, name))}  ${name}\n`).join(''))
}

/** Fails unless each of these files is the one that SHA256SUMS names. */
export function checkSums(folder, names) {
  const lines = readFileSync(join(folder, SUMS), 'utf8').split('\n').map((line) => /^([0-9a-f]{64}) {2}(.+)$/.exec(line)).filter(Boolean)
  for (const name of names) {
    const found = lines.filter(([, , other]) => other === name)
    if (found.length !== 1) throw new Error(`${SUMS} does not name ${name} once.`)
    if (found[0][1] !== sumOf(join(folder, name))) throw new Error(`${name} is not the file that was built.`)
  }
}

await start(import.meta.filename, ([what, from, folder]) => {
  const versions = versionsOf(join(import.meta.dirname, '../..')), names = partsFor(versions)[from]
  if (!folder || !(what === 'collect' || (what === 'give' && names))) throw new Error('Usage: node scripts/release/files.mjs give mac|windows|linux|packages <folder> | collect <parts> <folder>')
  if (what === 'give') demand(names.filter((name) => !existsSync(join(folder, name))).map((name) => `${name} is missing.`))
  const sums = what === 'give' ? sumsOf(folder, names) : collect(from, folder, versions, process.env)
  tell('sums', JSON.stringify(sums)); console.log(Object.entries(sums).map(([name, sum]) => `${sum}  ${name}`).join('\n'))
})
