// Loaded with `-r` into the app and its engine. Like a disk that never answers: a pipe that nobody writes to passes for an ordinary
// file, so reading it never ends, and Node can't take that back. Without this the app sees what it is, and leaves it alone.
const { appendFileSync } = require('node:fs'), files = require('node:fs/promises'), { join } = require('node:path')
const { stat } = files
files.stat = async (path, ...rest) => {
  const found = await stat(path, ...rest)
  if (found.isFIFO()) { appendFileSync(join(process.env.ALONE, 'stuck'), `${process.pid}\n`); found.isFile = () => true }
  return found
}
require('node:module').syncBuiltinESMExports()
