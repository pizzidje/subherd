// Stands in for Vite while notices.mjs builds: the same, but it remembers what was put together.
import { join, resolve } from 'node:path'
import * as vite from 'vite'
import { note } from './records.mjs'

export * from 'vite'

export async function build(config) {
  const seen = new Set()
  let folder
  const watcher = {
    name: 'remember', enforce: 'post',
    configResolved({ root, build: { outDir } }) { folder = resolve(root, outDir) },
    // Pictures and styles are no part of the scripts in the result.
    buildEnd() { for (const file of this.getModuleIds()) if (/\.(css|s[ac]ss|less|svg|png|woff2?|ttf|otf|gif|jpe?g|webp|wasm)(\?|$)/.test(file)) seen.add(file) },
  }
  // Vite doesn't say what a style brings in by itself, so none may do that until somebody teaches this file to follow it.
  const styles = { name: 'styles', enforce: 'pre', transform(code, file) { if (/\.(css|s[ac]ss|less)(\?|$)/.test(file) && /@(import|use|forward)\b|url\(\s*(?!["']?(data:|#))/i.test(code)) throw new Error(`notices.mjs can't follow what ${file} brings in.`) } }
  const result = await vite.build({ ...config, plugins: [...(config?.plugins ?? []), styles, watcher] })
  for (const { output } of [result].flat()) {
    for (const part of output) if (part.type === 'chunk') for (const [file, { renderedLength }] of Object.entries(part.modules)) if (renderedLength > 0) seen.add(file)
    note({ inputs: [...seen].map((file) => file.replace(/[?#].*$/, '')), outputs: output.map(({ fileName }) => join(folder, fileName)) })
  }
  return result
}
