/**
 * Does the work, and removes everything after it: also after Ctrl+C, when the system ends this, and after a mistake.
 * `end` may take its time; `removeNow` can't wait for anything and has to work at any moment. Ends the program.
 */
export async function thenCleanUp(work, { end, removeNow }) {
  // For an end that nobody here is asked about.
  process.once('exit', removeNow)
  const stopped = new Promise((resolve) => { for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => resolve(true)) })
  let isStopped = false
  try { isStopped = await Promise.race([stopped, work().then(() => false)]) } finally {
    try { await end() } finally { process.off('exit', removeNow); removeNow() }
  }
  if (isStopped) console.log('Stopped before there was a result.')
  process.exit(isStopped ? 1 : process.exitCode)
}

/** Fails when something takes too long. */
export const within = (seconds, what, promise) => {
  let timer
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Waited ${seconds} seconds for ${what}`)), seconds * 1_000) })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}
