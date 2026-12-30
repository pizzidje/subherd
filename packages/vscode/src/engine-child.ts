import { fork, type ChildProcess } from 'node:child_process'
import type { Child } from '@subherd/host/engine-host'
import type { FromEngine } from '@subherd/host/protocol'

/** Starts the engine with VS Code's own Node, so the user needs no other one. */
export function forkEngine(file: string): Child {
  // Without `execArgv`, a debugger that is attached to VS Code would stop the engine too.
  let child: ChildProcess, over = false, exited = () => {}
  try { child = fork(file, [], { execArgv: [], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }) } catch {
    // Some errors of the system come at once. Nobody listens yet, so this reports the end a moment later.
    return { send() { throw new Error('The engine never started') }, onMessage() {}, onExit(listener) { setImmediate(listener) }, kill() {} }
  }
  // Whoever listens starts another engine, so this counts once, whatever Node tells.
  const end = () => { if (!over) { over = true; exited() } }
  child.on('exit', end)
  // A program that never started has no exit.
  child.on('error', () => { if (child.pid === undefined) end() })
  return {
    send(message) {
      if (!child.connected) throw new Error('The engine is gone')
      // A message that is lost after this belongs to an engine that ends, and that is noticed anyway.
      child.send(message, () => {})
    },
    onMessage: (listener) => { child.on('message', (message) => listener(message as FromEngine)) },
    onExit: (listener) => { exited = listener },
    kill: () => { child.kill() },
  }
}
