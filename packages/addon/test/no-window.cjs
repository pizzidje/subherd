// Loaded with `-r` before anything that could open a window. A Mac's opener is started by its full path, so a stand-in on PATH is not
// found, and the real one would open a window for whoever runs the tests. OPENERS is the folder with the stand-ins.
const child = require('node:child_process'), { basename, join } = require('node:path')
const { spawn } = child
child.spawn = (program, ...rest) => spawn(process.platform === 'win32' ? program : join(process.env.OPENERS, basename(program)), ...rest)
require('node:module').syncBuiltinESMExports()
