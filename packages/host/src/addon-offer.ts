import { setTimeout as wait } from 'node:timers/promises'
import { whyRefused } from '@subherd/engine'
import { addonCommands, placeAddon, whyNotPlaced } from './addon.js'

const LONGEST_FINISH = 3_000

/** `source` is the add-on among the app's own files. It is offered from the data folder, because those may move with every update. */
interface Options { source: string; dataDir: string; platform: NodeJS.Platform }

/** Prepares the add-on. Gives what to type to install it, and in plain words why that isn't possible now. Never fails. */
export async function offerAddon({ source, dataDir, platform }: Options): Promise<{ command: string; problem?: string }> {
  const { addonCommand: command } = addonCommands(dataDir, platform)
  const refused = whyRefused(dataDir)
  if (refused !== undefined) return { command, problem: refused }
  try { await placeAddon(source, dataDir) } catch (error) { return { command, problem: `The add-on could not be prepared. ${whyNotPlaced(error, dataDir)}` } }
  return { command }
}

export interface Offering {
  /** For each look at the app: prepares the add-on, and tries again after a failure. */
  look(): void
  /**
   * For before the app goes: waits for what is being prepared at the moment, a few seconds at most. Half an add-on would not work until
   * the next start, and its lock would stand in the way of that start. False when the time ran out: a read that never ends then keeps
   * the whole process from ending by itself. Nothing when there is nothing to wait for.
   */
  finish(): Promise<boolean> | undefined
}

/** For an app that stays open. `again` tells the user how to try again after a failure. */
export function keepOffering({ again, ...options }: Options & { again: string }, tell: (problem?: string) => void): Offering {
  let isPlaced = false, placing: Promise<void> | undefined
  return {
    look() {
      if (isPlaced) return
      placing ??= offerAddon(options).then(({ problem }) => {
        placing = undefined
        isPlaced = problem === undefined
        tell(problem === undefined ? undefined : `${problem} ${again}`)
      })
    },
    finish: () => placing && Promise.race([placing.then(() => true, () => true), wait(LONGEST_FINISH, false)]),
  }
}
