// What `/subherd:open` runs: opens the dashboard in a terminal window of its own and prints what Claude is to repeat. It always
// ends well, because after a failure Claude Code shows only that a command failed. This file is read by any Node, also one that is too
// old for the app, so nothing newer than Node 12 may be used here.
const [major, minor] = process.versions.node.split('.').map(Number)
const say = (text) => { process.stdout.write(`${text}\n`) }

if (major < 22 || (major === 22 && minor < 12)) say(`Subherd needs Node 22.12 or later, and this is ${process.versions.node}, so get a newer one from https://nodejs.org.`)
else {
  import('./app/open.js').then(({ openDashboard }) => openDashboard()).then(say, () => {
    // The error itself is for nobody's screen, and it could not be mended there.
    say('Subherd could not start, because a part of the plugin is missing or damaged.')
  })
}
