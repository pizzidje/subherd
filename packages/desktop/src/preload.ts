import { contextBridge, ipcRenderer } from 'electron'
import { makeBridge } from '@subherd/host/make-bridge'
import { fromArguments, type Shown } from '@subherd/host/protocol'
import { version } from '../package.json'
import type { Bridge } from '../../ui/src/bridge.js'

/** Calls the listener with what is known now, and after every change. */
const follow = <T>(channel: 'shown' | 'addon-problem') => (listener: (value: T) => void): (() => void) => {
  const handler = (_event: unknown, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  ipcRenderer.send(channel) // answers with what is known now
  return () => { ipcRenderer.off(channel, handler) }
}

/** Calls the listener when the app itself wants something from the screens. */
const hear = <T>(channel: 'open-run' | 'open-settings') => (listener: (value: T) => void): (() => void) => {
  const handler = (_event: unknown, value: T) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => { ipcRenderer.off(channel, handler) }
}

contextBridge.exposeInMainWorld('dashboard', {
  ...makeBridge({
    platform: process.platform,
    version,
    ...fromArguments(process.argv),
    call: (method, args) => ipcRenderer.invoke('call', method, args),
    onShown: follow<Shown>('shown'),
    retry: () => ipcRenderer.send('retry'),
  }),
  onAddonProblem: follow<string | undefined>('addon-problem'),
  notifies: true,
  onOpenRun: hear<string>('open-run'),
  onOpenSettings: hear<void>('open-settings'),
} satisfies Bridge)
