// Runs the engine in its own process, because VS Code has one process for all extensions.
import type { ToEngine } from '@subherd/host/protocol'
import { serveEngine } from '@subherd/host/serve-engine'

// Also when VS Code was killed: nothing may stay behind.
process.on('disconnect', () => process.exit())
// It may have died while this was loading, and Node doesn't always tell about that.
if (!process.connected) process.exit()
await serveEngine({
  // Without a function for the result, a message to a VS Code that is gone would be an error.
  send: (message) => { process.send?.(message, () => {}) },
  onMessage: (listener) => { process.on('message', (message) => listener(message as ToEngine)) },
})
