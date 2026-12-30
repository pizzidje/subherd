#!/usr/bin/env node
// Lists what every recent agent is doing, once, or live with --watch.
import { createEngine } from '../index.js'
import { renderList } from '../list.js'
import { firstOf } from '../words.js'

const { stdout } = process
const watching = process.argv.includes('--watch')
const engine = createEngine()

function draw(): void {
  if (!watching || !stdout.isTTY) { stdout.write(`${renderList(engine.getState(), Date.now()).join('\n')}\n`); return }
  const width = stdout.columns
  const lines = renderList(engine.getState(), Date.now(), stdout.rows - 1).map((l) => `${firstOf(l, width)}\x1b[K`)
  stdout.write(`\x1b[H${lines.join('\n')}\x1b[J`)
}

await engine.start()
if (watching) {
  // Use the terminal's second screen, so earlier output is back after leaving.
  if (stdout.isTTY) stdout.write('\x1b[?1049h\x1b[?25l')
  draw()
  engine.onChange(draw)
  if (stdout.isTTY) { setInterval(draw, 1_000); stdout.on('resize', draw) }
  const leave = () => {
    if (stdout.isTTY) stdout.write('\x1b[?25h\x1b[?1049l')
    void engine.stop().then(() => process.exit(0))
  }
  process.on('SIGINT', leave)
  process.on('SIGTERM', leave)
} else {
  draw()
  await engine.stop()
}
