import { formatDuration, formatTokens, isOver, type Card, type RunSummary, type Status } from '@subherd/engine/browser'
import { memo, useEffect, useMemo, useState } from 'react'
import type { Bridge } from './bridge.js'
import { STATUS_WORD } from './card-text.js'
import { Name } from './Name.js'
import { StatusMark } from './StatusMark.js'

const AT_A_TIME = 200
const OVER = (Object.keys(STATUS_WORD) as Status[]).filter(isOver)
export const nameOf = (project: string) => project.split(/[\\/]/).filter(Boolean).at(-1) ?? project

/** Finished runs, newest first. Read again whenever a run ends or the connection returns, but only while a screen needs them. */
export function useHistory(bridge: Bridge, wanted: boolean, live: boolean, cards: Card[]): RunSummary[] | 'failed' | undefined {
  const [runs, setRuns] = useState<RunSummary[] | 'failed'>()
  // A run that ends can also leave the board at once, so one that is gone counts too.
  const ended = cards.map((c) => `${c.id} ${c.over}`).sort().join()
  useEffect(() => {
    if (!wanted) return
    let gone = false
    bridge.getHistory().then((all) => { if (!gone) setRuns(all.filter((r) => isOver(r.status))) }, () => { if (!gone) setRuns((old) => (Array.isArray(old) ? old : 'failed')) })
    return () => { gone = true }
  }, [bridge, wanted, live, ended])
  return runs
}

/** The start of a day such as 2026-12-27, some days later if asked, in local time. */
function dayOf(date: string, later = 0): number {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year!, month! - 1, day! + later).getTime()
}

const Row = memo(function Row({ run, onOpen }: { run: RunSummary; onOpen(id: string): void }) {
  const when = new Date(run.endedAt)
  return (
    <li>
      <button type="button" className="run" data-run={run.id} onClick={() => onOpen(run.id)}>
        <StatusMark status={run.status} />{' '}
        <span className="who"><Name className="name" of={run.agentType} />{' '}<Name className="quiet" of={run.title} /></span>{' '}
        <Name className="quiet" of={nameOf(run.project)} />{' '}
        <time dateTime={when.toISOString()}>{when.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>{' '}
        <span>{formatDuration(run.endedAt - run.startedAt)}</span>{' '}
        <span>{formatTokens(run.tokens)}</span>
      </button>
    </li>
  )
})

/** Every past run, with ways to find one. The project is chosen in the side panel. */
export function History({ runs, project, onOpen }: { runs: RunSummary[] | 'failed' | undefined; project: string; onOpen(id: string): void }) {
  const [filters, setFilters] = useState({ text: '', status: '', from: '', to: '' })
  const [most, setMost] = useState(AT_A_TIME)
  const set = (patch: Partial<typeof filters>) => { setFilters({ ...filters, ...patch }); setMost(AT_A_TIME) }
  const found = useMemo(() => {
    const words = filters.text.toLowerCase().split(/\s+/).filter(Boolean)
    const from = filters.from ? dayOf(filters.from) : -Infinity
    const to = filters.to ? dayOf(filters.to, 1) : Infinity
    return (Array.isArray(runs) ? runs : []).filter((r) => {
      const text = `${r.agentType} ${r.title}`.toLowerCase()
      return (!project || r.project === project) && (!filters.status || r.status === filters.status) && r.endedAt >= from && r.endedAt < to && words.every((w) => text.includes(w))
    })
  }, [runs, project, filters])

  if (runs === undefined) return <p className="empty">Reading your history</p>
  if (runs === 'failed') return <p className="empty">Could not read your history.</p>
  if (!runs.length) return <p className="empty">No runs yet. Every subagent you run is kept here.</p>
  return (
    <>
      <div className="filters">
        <input type="search" aria-label="Search agents and titles" placeholder="Search agents and titles" value={filters.text} onChange={(e) => set({ text: e.target.value })} />
        <select aria-label="Status" value={filters.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">Any status</option>
          {OVER.map((s) => <option key={s} value={s}>{STATUS_WORD[s]}</option>)}
        </select>
        <label>From <input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>To <input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} /></label>
        <span className="quiet" role="status">{found.length.toLocaleString('en')} run{found.length === 1 ? '' : 's'}</span>
      </div>
      {found.length === 0 && <p className="empty">No run matches. Try fewer words or a wider date range.</p>}
      <ul className="runs">{found.slice(0, most).map((r) => <Row key={r.id} run={r} onOpen={onOpen} />)}</ul>
      {found.length > most && <button type="button" className="more" onClick={() => setMost(most + AT_A_TIME)}>Show more</button>}
    </>
  )
}
