import type { Bridge } from '../../ui/src/bridge.js'
import type { AddonCommands, Method, Shown } from './protocol.js'

// This runs inside the page's window, so nothing here may need Node.
interface Options extends AddonCommands {
  platform: string
  version: string
  call(method: Method, args: unknown[]): Promise<unknown>
  /** Calls the listener with what is known now, and after every change. */
  onShown(listener: (shown: Shown) => void): () => void
  retry(): void
}

/** What the screens use to reach the engine, whichever app they are in. */
export function makeBridge({ platform, version, addonCommand, removeCommand, typeIn, call: send, onShown, retry }: Options): Bridge {
  const call = <T>(method: Method, ...args: unknown[]) => send(method, args) as Promise<T>

  /** Every message holds the settings, but only changes are worth passing on. */
  function onSettings(listener: Parameters<Bridge['onSettings']>[0]): () => void {
    let last = ''
    return onShown(({ settings }) => {
      const text = JSON.stringify(settings)
      if (!settings || text === last) return
      last = text
      listener(settings)
    })
  }

  return {
    platform,
    version,
    addonCommand,
    removeCommand,
    typeIn,
    onBoard: (listener) => onShown(({ board }) => { if (board) listener(board) }),
    onConnection: (listener) => onShown(({ connection, problem }) => listener(connection, problem)),
    getDetails: (runId, find = []) => call('getDetails', runId, find),
    getHistory: () => call('getHistory'),
    onSettings,
    changeSettings: (patch) => call('changeSettings', patch),
    getLessons: () => call('getLessons'),
    rate: (runId, rating) => call('rate', runId, rating),
    dismiss: (itemId, dismissed) => call('dismiss', itemId, dismissed),
    retry: () => retry(),
  }
}
