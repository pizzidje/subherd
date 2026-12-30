// What the plugin's hooks start: reads what Claude Code gives, and prints a note or nothing. Whatever happens, it ends well and shows
// no error, because it runs inside somebody's session.
import { text } from 'node:stream/consumers'
import { answer } from './note-hook.js'

/** Claude Code would stop it after 5 seconds, and say so. */
const LONGEST = 3_000
const end = () => process.exit(0)

process.on('uncaughtException', end)
process.stdout.on('error', end)
setTimeout(end, LONGEST)

let cleanUp = async () => {}
async function run(): Promise<void> {
  const said = await answer(JSON.parse(await text(process.stdin)), { later: (work) => { cleanUp = work } })
  await new Promise<void>((done) => { process.stdout.write(said, () => done()) })
  await cleanUp()
}
void run().then(end, end)
