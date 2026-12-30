#!/usr/bin/env node
// The first file: it says whether this Node is new enough, and only then loads the app, which an older one may not even
// be able to read. Nothing newer than Node 12 may be used here.
import { tooOld } from './node-version.js'

const problem = tooOld(process.versions.node)
if (problem) {
  process.stderr.write(`${problem}\n`)
  process.exitCode = 1
} else void import('./start.js')
