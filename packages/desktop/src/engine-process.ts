// Runs the engine in its own process, so that reading a large log never blocks the window.
import type { ToEngine } from '@subherd/host/protocol'
import { serveEngine } from '@subherd/host/serve-engine'

const port = process.parentPort
await serveEngine({
  send: (message) => port.postMessage(message),
  onMessage: (listener) => { port.on('message', ({ data }: { data: ToEngine }) => listener(data)) },
})
