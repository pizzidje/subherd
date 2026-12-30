import { formatDuration, type RoundDetails, type WorkItem } from '@subherd/engine/browser'
import { memo, useEffect, useRef } from 'react'
import { clean, techOf } from './card-text.js'

export const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

interface ItemProps { kind: WorkItem['kind']; at: number; text: string; /** The tool, and what it was used on. */ tech?: string; failed: boolean; took: string; found: boolean }
const Item = memo(function Item({ kind, at, text, tech, failed, took, found }: ItemProps) {
  return (
    <li className={kind} data-failed={failed} data-found={found}>
      <time dateTime={new Date(at).toISOString()}>{clock(at)}</time>
      <span className="what"><bdi>{text}</bdi>{tech && <span className="tech"><bdi>{tech}</bdi></span>}</span>
      <span className="took">{failed ? `failed, ${took}` : took}</span>
    </li>
  )
})

const tookOf = (w: WorkItem, over: boolean) => (w.kind === 'said' ? '' : w.kind === 'note' ? 'note' : w.endedAt !== undefined ? formatDuration(w.endedAt - w.at) : over ? 'no answer' : `now, ${formatDuration(Math.max(0, Date.now() - w.at))}`)

const NONE: string[] = []
/** What an agent said and did, in the order it is given. `before` is how many come before the first, so that an item stays the same one. */
export const Items = ({ work, before = 0, over, highlight = NONE }: { work: WorkItem[]; before?: number; over: boolean; highlight?: string[] }) => work.map((w, i) => (
  <Item key={w.kind === 'did' ? w.callId : `${w.kind} ${Math.abs(before + i)} ${w.at}`} kind={w.kind} at={w.at} text={w.kind === 'said' ? w.text : clean(w.text)} took={tookOf(w, over)}
    tech={w.kind === 'did' ? clean(techOf(w)) : undefined} failed={w.kind === 'did' && w.failed} found={w.kind === 'did' && highlight.includes(w.callId)} />
))

/** All of it, newest first. */
export function Work({ round, highlight, over }: { round: RoundDetails; highlight: string[]; over: boolean }) {
  const list = useRef<HTMLOListElement>(null)
  const first = highlight[0]
  useEffect(() => { if (first !== undefined) list.current?.querySelector('[data-found="true"]')?.scrollIntoView?.({ block: 'center' }) }, [first])
  const missing = round.earlier ? `${round.earlier.toLocaleString('en')} earlier entries are not shown` : null
  if (!round.work.length) return <p className="quiet">{missing ?? 'Nothing yet.'}</p>
  return (
    <>
      <ol className="work" ref={list}><Items work={round.work.toReversed()} before={1 - round.work.length} over={over} highlight={highlight} /></ol>
      {missing && <p className="quiet">{missing}</p>}
    </>
  )
}
