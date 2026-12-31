import { AGENT_WROTE, CHECK_IT, firstOf, formatCount, formatDuration, isOver, stepOf, type Rating, type RunDetails, type Status } from '@subherd/engine/browser'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Bridge } from './bridge.js'
import { clean, progressText } from './card-text.js'
import { ErrorScreen } from './ErrorScreen.js'
import { focusFirst } from './keep-place.js'
import { onBeat, TICKS } from './mascots/clock.js'
import { poseOf, type Look } from './mascots/looks.js'
import { Mascot } from './mascots/Mascot.js'
import { Name } from './Name.js'
import { StatusMark } from './StatusMark.js'
import { Steps } from './Steps.js'
import { Thumbs } from './Thumbs.js'
import { clock, Work } from './Work.js'

const LETTERS_FIRST = 5_000
const REQUEST_FIRST = 400

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return <section aria-labelledby={id}><h3 id={id}>{title}</h3>{children}</section>
}

/** Text from a log, shortened until asked for more. */
function LongText({ text, first }: { text: string; first: number }) {
  const [all, setAll] = useState(false)
  const short = !all && text.length > first
  return (
    <>
      <p className="long"><bdi>{short ? `${firstOf(text, first)}…` : text}</bdi></p>
      {short && <button type="button" className="link" onClick={() => setAll(true)}>Show all</button>}
    </>
  )
}

function OverTime({ points, startedAt }: { points: { at: number; total: number }[]; startedAt: number }) {
  const last = points.at(-1)
  if (points.length < 2 || !last || last.at <= startedAt || !last.total) return null
  const line = points.map(({ at, total }) => `${(((at - startedAt) / (last.at - startedAt)) * 200).toFixed(1)},${(38 - (total / last.total) * 36).toFixed(1)}`).join(' ')
  const text = `${formatCount(last.total)} tokens over ${formatDuration(last.at - startedAt)}`
  return <figure className="over-time"><svg viewBox="0 0 200 40" preserveAspectRatio="none" role="img" aria-label={text}><polyline points={`0,38 ${line}`} /></svg><figcaption>{text}</figcaption></figure>
}

const Rows = ({ rows }: { rows: [string, string][] }) => <dl className="rows">{rows.map(([name, value], i) => <div key={`${i} ${name}`}><dt><Name of={name} /></dt><dd>{value}</dd></div>)}</dl>

type OnRate = (runId: string, rating: Rating | null) => Promise<boolean>

function YourRating({ run, onRate }: { run: RunDetails; onRate: OnRate }) {
  /** The last click, while it is being saved. Meanwhile it counts more than what is read. */
  const [saving, setSaving] = useState<{ rating: Rating | null }>()
  const [failed, setFailed] = useState(false)
  const newest = useRef(saving)
  const rating = saving ? saving.rating : run.rating ?? null
  const rate = async (to: Rating | null) => {
    const own = newest.current = { rating: to }
    setSaving(own)
    const saved = await onRate(run.id, to)
    // A later click is still on its way, and has the last word.
    if (newest.current !== own) return
    setSaving(undefined)
    setFailed(!saved)
  }
  return (
    <Part title="Was this good work?">
      <Thumbs name={clean(run.agentType)} rating={rating} onRate={(r) => { void rate(r) }} />
      {failed && <p className="wrong" role="alert">Could not save that. Try again.</p>}
    </Part>
  )
}

function Loaded({ run, highlight, lookFor, onRate, onOpen }: { run: RunDetails; onRate: OnRate; lookFor(agentType: string): Look; highlight: string[]; onOpen(id: string): void }) {
  const [picked, setPicked] = useState<number>()
  const id = useId()
  const holding = highlight.length ? run.rounds.findLast((r) => r.work.some((w) => w.kind === 'did' && highlight.includes(w.callId)))?.index : undefined
  const round = run.rounds.find((r) => r.index === (picked ?? holding)) ?? run.rounds.at(-1)!
  const over = isOver(round.status)
  const list = round.checklist
  const { tokens: t } = run
  const [all, setAll] = useState(false)
  /** With a step to follow, the whole work is only in the way. */
  const folds = !!list?.current && !highlight.length
  const start = useRef<HTMLDivElement>(null)
  // What had the focus can go away with an old plan or an old round. The user may be typing somewhere else then, and this would take the keyboard away.
  useLayoutEffect(() => { if (document.hasFocus() && document.activeElement === document.body) start.current?.focus({ preventScroll: true }) }, [run])

  const moveTab = (e: KeyboardEvent<HTMLElement>) => {
    const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')]
    const to = tabs[tabs.indexOf(e.target as HTMLElement) + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : NaN)]
    if (!to) return
    to.focus()
    to.click()
  }

  return (
    <>
      <header>
        <Mascot look={lookFor(run.agentType)} pose={poseOf(run.status)} still={isOver(run.status)} />
        <div className="who">
          <h2><Name of={run.agentType} /></h2>
          <p><Name of={run.title} /></p>
          <p className="facts">
            <StatusMark status={round.status} />
            {round.progress !== null && <strong>{progressText(round.progress, stepOf(round.checklist, round.status))}</strong>}
            <span>{formatDuration((over ? round.endedAt : Math.max(Date.now(), round.endedAt)) - round.startedAt)}</span>
            <span>{round.toolCalls} tool call{round.toolCalls === 1 ? '' : 's'}</span>
            {run.model && <span>{clean(run.model)}</span>}
          </p>
        </div>
      </header>
      {run.rounds.length > 1 && (
        <div className="tabs" role="tablist" aria-label="Rounds" onKeyDown={moveTab}>
          {run.rounds.toReversed().map((r) => (
            <button key={r.index} type="button" role="tab" id={`${id}-${r.index}`} aria-controls={`${id}-round`} aria-selected={r === round} tabIndex={r === round ? 0 : -1} onClick={() => setPicked(r.index)}>Round {r.index + 1}</button>
          ))}
        </div>
      )}
      {!run.fromLog && <p className="notice">Claude Code has removed this log. These are the saved numbers.</p>}
      <div className="columns" {...(run.rounds.length > 1 ? { role: 'tabpanel', id: `${id}-round`, 'aria-labelledby': `${id}-${round.index}` } : {})}>
        <div key={round.index} ref={start} tabIndex={-1}>
          {list && <Part title="Steps"><Steps round={round} opens={run.fromLog} found={highlight} /></Part>}
          {round.request && <Part title="Task"><LongText text={round.request} first={REQUEST_FIRST} /></Part>}
          {round.result && <Part title="Result"><LongText text={round.result} first={LETTERS_FIRST} /></Part>}
          {run.fromLog && (
            <Part title={folds ? 'All work' : 'Work'}>
              {folds && <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide' : 'Show'}</button>}
              {(all || !folds) && <Work round={round} highlight={highlight} over={over} />}
            </Part>
          )}
        </div>
        <div>
          {isOver(run.status) && <YourRating run={run} onRate={onRate} />}
          {run.lesson && <Part title="What would have helped"><p className="long"><span className="quiet">{AGENT_WROTE}</span> <bdi>{run.lesson}</bdi></p><p className="quiet">{CHECK_IT}</p></Part>}
          <Part title="Tokens, whole run">
            <Rows rows={[['Input', formatCount(t.input)], ['Output', formatCount(t.output)], ['Cache read', formatCount(t.cacheRead)], ['Cache write', formatCount(t.cacheWrite5m + t.cacheWrite1h)]]} />
            <p className="quiet">At least: Claude Code does not log every request.</p>
            <OverTime points={round.tokensOverTime} startedAt={round.startedAt} />
          </Part>
          {run.nested.length > 0 && (
            <Part title="Agents it started">
              {run.nested.map((n) => <button key={n.id} type="button" className="nested" onClick={() => onOpen(n.id)}><Name of={n.agentType} /><StatusMark status={n.status} /><Name className="quiet" of={n.title} /></button>)}
            </Part>
          )}
          {round.errors.length > 0 && <Part title="Errors"><Rows rows={round.errors.map((e) => [e.text, clock(e.at)])} /></Part>}
          {round.tools.length > 0 && <Part title="Tools"><Rows rows={round.tools.map((x) => [x.name, `${x.count}${x.failed ? `, ${x.failed} failed` : ''}`])} /></Part>}
          {round.files.length > 0 && <Part title="Files changed"><ul className="files">{round.files.map((f) => <li key={f} title={clean(f)}><Name of={f} /></li>)}</ul></Part>}
        </div>
      </div>
    </>
  )
}

interface Props { bridge: Bridge; runId: string; /** Asked for from outside the page, so what had the focus here is not where the user came from. */ fromOutside: boolean; /** The engine may not know every run yet. */ starting: boolean; lookFor(agentType: string): Look; /** As on the card; a change is worth another look. */ status?: Status; /** So is another number here: a rating has changed, here or in another version. */ detailsAt?: number; highlight?: string[]; onRate: OnRate; onOpen(id: string): void; onClose(): void }

const NONE: string[] = []
const RETRY_AFTER = 1_000

/** One run in full, over the screen it was opened from. */
export function Details({ bridge, runId, fromOutside, starting, lookFor, status, detailsAt, highlight = NONE, onRate, onOpen, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [run, setRun] = useState<RunDetails | null | 'reading' | 'failed'>('reading')

  const now = useRef({ runId, fromOutside })
  now.current = { runId, fromOutside }
  const byUser = useRef(false)
  const leave = () => { byUser.current = true; onClose() }

  // A layout effect, because the dialog has to be closed before it leaves the page: until then nothing else can take the focus.
  useLayoutEffect(() => {
    const opener = document.activeElement
    const shown = dialog.current!
    shown.showModal()
    return () => {
      // They also close by themselves when the connection is lost. The user may be typing somewhere else then, and both of these would take the keyboard away.
      // Who closes them is here, even when the page, which may just have opened, is not told yet that it has the focus.
      if (!byUser.current && !document.hasFocus()) return
      shown.close()
      const { runId, fromOutside } = now.current
      const card = [...document.querySelectorAll<HTMLElement>('[data-run]')].find((e) => e.dataset.run === runId)
      // The icon of the view is always there.
      focusFirst(...(fromOutside ? [card, opener] : [opener, card]), document.querySelector('.views [aria-current]'))
    }
  }, [])

  // The dialog itself has the focus, because what is in it gets replaced.
  useEffect(() => { setRun('reading'); dialog.current!.focus() }, [runId])

  const live = run !== null && typeof run === 'object' && !isOver(run.status)
  /** Another look follows, but until then the saved rating must not be the old one. */
  const rate: OnRate = (id, rating) => onRate(id, rating).then((saved) => {
    if (saved) setRun((old) => (old && typeof old === 'object' && old.id === id ? { ...old, rating: rating ?? undefined } : old))
    return saved
  })
  useEffect(() => {
    let gone = false, busy = false, retry: ReturnType<typeof setTimeout> | undefined
    // Before the engine is ready, not finding a run means nothing yet.
    const read = (isRetry = false) => {
      if (busy) return
      busy = true
      bridge.getDetails(runId, highlight).then((r) => { if (!gone) setRun(r ?? (starting ? 'reading' : null)) }, () => {
        if (gone) return
        setRun((old) => (old && typeof old === 'object' ? old : starting ? 'reading' : 'failed'))
        // Nothing else asks again for a run that is over, so what changed would stay hidden.
        if (!live && !isRetry) retry = setTimeout(() => read(true), RETRY_AFTER)
      }).finally(() => { busy = false })
    }
    read()
    const stop = live ? onBeat((count) => { if (count % TICKS === 0) read() }) : undefined
    return () => { gone = true; clearTimeout(retry); stop?.() }
  }, [bridge, runId, starting, highlight, live, status, detailsAt])

  return (
    <dialog ref={dialog} tabIndex={-1} className="details" aria-label={run && typeof run === 'object' ? `Details of ${clean(run.agentType)}` : 'Details'} onCancel={(e) => { e.preventDefault(); leave() }} onClick={(e) => { if (e.target === dialog.current) leave() }}>
      <div className="sheet">
        <button type="button" className="close" aria-label="Close" onClick={leave}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" /></svg></button>
        {run && typeof run === 'object'
          ? <ErrorScreen key={run.id}><Loaded run={run} lookFor={lookFor} highlight={highlight} onRate={rate} onOpen={onOpen} /></ErrorScreen>
          : <p className="empty">{run === 'reading' ? 'Reading the log' : run === 'failed' ? 'Could not read this run.' : 'This run can no longer be found.'}</p>}
      </div>
    </dialog>
  )
}
