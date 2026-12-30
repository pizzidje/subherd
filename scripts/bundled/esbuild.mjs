// Stands in for esbuild while notices.mjs builds: the same, but it remembers what was put together.
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'
import { note } from './records.mjs'

export * from 'esbuild'

export async function build(options) {
  const result = await esbuild.build({ ...options, metafile: true }), base = options.absWorkingDir ?? process.cwd()
  const outputs = Object.entries(result.metafile.outputs)
  // A file that isn't an ordinary one keeps its name, which nobody will know: `packagesOf` then stops.
  const isFile = (path) => !/^[a-z-]{2,}:|^</.test(path)
  note({
    inputs: [
      ...outputs.flatMap(([, output]) => Object.entries(output.inputs).filter(([, { bytesInOutput }]) => bytesInOutput > 0).map(([path]) => (isFile(path) ? resolve(base, path) : path))),
      // It adds small helpers of its own, about which it says nothing.
      join(dirname(fileURLToPath(import.meta.resolve('esbuild/package.json'))), 'helpers'),
    ],
    outputs: outputs.map(([path]) => resolve(base, path)),
  })
  return result
}
export function context() { throw new Error('notices.mjs only knows what `build` of esbuild makes.') }
export const buildSync = context
