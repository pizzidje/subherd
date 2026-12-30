import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { run } from './cli.js'

// The add-on is beside the app, or the app is inside the add-on.
const beside = join(import.meta.dirname, 'addon'), addon = existsSync(beside) ? beside : join(import.meta.dirname, '..')
const code = await run(process.argv.slice(2), process, addon)
// After an error something may still be running. Otherwise the app ends by itself.
if (code) process.exit(code)
