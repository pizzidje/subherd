import type { Board } from '@subherd/engine/browser'
import { useEffect, useRef, useState } from 'react'
import type { Bridge } from './bridge.js'
import { isTicking, onBeat, TICKS } from './mascots/clock.js'

/** Which agents there are and how they are doing: worth showing at once. */
const shapeOf = (board: Board) => JSON.stringify([board.problems, board.feedback.map((i) => i.id), board.detailsAt, board.projects.map((p) => [p.path, p.finishedCount, p.finished.map((c) => c.rating), p.running.map((c) => [c.id, c.status, c.progress, c.rounds])])])

/**
 * The newest board and the time. Changes wait for the shared clock, so they cost no redraw of their own:
 * agents and statuses for the next tick, plain numbers for at most half a second.
 * With `stopped`, the time stands still.
 */
export function useBoard(bridge: Bridge, stopped: boolean): { board: Board | undefined; now: number } {
  const [shown, setShown] = useState<{ board?: Board; now: number }>(() => ({ now: Date.now() }))
  const waiting = useRef<{ board: Board; urgent: boolean }>(undefined)
  const shape = useRef('')
  /** The clock also runs for others, and then nobody here would take out what waits. */
  const listening = useRef(false)

  useEffect(() => bridge.onBoard((board) => {
    const next = shapeOf(board)
    const urgent = next !== shape.current || (waiting.current?.urgent ?? false)
    shape.current = next
    if (listening.current && isTicking()) waiting.current = { board, urgent }
    else setShown({ board, now: Date.now() })
  }), [bridge])

  const counts = !stopped && (shown.board?.runningCount ?? 0) > 0
  useEffect(() => {
    if (!counts) return
    listening.current = true
    const stop = onBeat((count) => {
      const next = waiting.current
      const due = count % TICKS === 0 || next?.urgent || (next && count % (TICKS / 2) === 0)
      if (!due) return
      waiting.current = undefined
      setShown((old) => ({ board: next?.board ?? old.board, now: Date.now() }))
    })
    return () => {
      stop()
      listening.current = false
      // Nothing may stay behind when the clock stops.
      const next = waiting.current
      waiting.current = undefined
      if (next) setShown({ board: next.board, now: Date.now() })
    }
  }, [counts])

  return { board: shown.board, now: shown.now }
}
