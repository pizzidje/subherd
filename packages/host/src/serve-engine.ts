import { Dashboard, defaultDataDir, whyRefused, type Rating, type SettingsPatch } from '@subherd/engine'
import type { Call, FromEngine, ToEngine } from './protocol.js'

interface Port {
  send(message: FromEngine): void
  onMessage(listener: (message: ToEngine) => void): void
}

/** Runs the engine for the app at the other end of the port. */
export async function serveEngine(port: Port): Promise<void> {
  const problem = whyRefused(defaultDataDir())
  // Nothing listens for calls yet, so nothing can be written.
  if (problem !== undefined) return port.send({ type: 'refused', problem })
  const dashboard = new Dashboard()

  /** The arguments were checked by `readCall`. */
  async function run({ method, args }: Call): Promise<unknown> {
    switch (method) {
      case 'getDetails': return dashboard.getDetails(args[0] as string, args[1] as string[])
      case 'getHistory': return dashboard.getHistory()
      case 'getLessons': return dashboard.getLessons()
      case 'changeSettings': return dashboard.changeSettings(args[0] as SettingsPatch)
      case 'rate': return dashboard.rate(args[0] as string, args[1] as Rating | null)
      case 'dismiss': return dashboard.dismiss(args[0] as string, args[1] as boolean)
    }
  }

  // The reason of a failure stays here: it could hold text from a log.
  port.onMessage((call) => { run(call).then((value) => port.send({ type: 'reply', id: call.id, value }), () => port.send({ type: 'reply', id: call.id, failed: true })) })
  dashboard.onBoard((board) => port.send({ type: 'board', board }))
  dashboard.onSettings((settings) => port.send({ type: 'settings', settings }))
  await dashboard.start()
}
