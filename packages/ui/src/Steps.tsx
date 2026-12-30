import { formatDuration, isOver, type RoundDetails, type WorkItem } from '@subherd/engine/browser'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { isBusy } from './card-text.js'
import { Name } from './Name.js'
import { Items } from './Work.js'

const SHOWN = 8

/** What the agent does in one step, in the order it happens, so that it reads like a story and the newest is at the end. */
function Walk({ work, current, over, missing, thinking }: { work: WorkItem[]; current: boolean; over: boolean; missing: boolean; thinking: boolean }) {
  const [all, setAll] = useState(false)
  const before = all ? 0 : Math.max(0, work.length - SHOWN)
  return (
    <>
      {missing && <p className="quiet">Earlier entries may be missing</p>}
      {before > 0 && <button type="button" className="link" onClick={(e) => { e.currentTarget.parentElement?.focus({ preventScroll: true }); setAll(true) }}>Show {before} earlier</button>}
      {work.length > 0 && <ol className="work"><Items work={work.slice(before)} before={before} over={over} /></ol>}
      {thinking && <p className="thinking">{work.length ? 'Working out what to do next' : 'Starting this step'}</p>}
      {!work.length && !thinking && !missing && <p className="quiet">{current && !over ? 'Nothing yet.' : 'The log shows no work for this step.'}</p>}
    </>
  )
}

/** Whether the start of a step can be among the entries that are left out. Calls that somebody asked to find stand before the others, and tell nothing about that. */
function lacksStart({ work, earlier }: RoundDetails, step: number, found: string[]): boolean {
  const kept = work.filter((w) => !(w.kind === 'did' && found.includes(w.callId))), first = kept.findIndex((w) => w.step === step)
  // A step that has only just begun has no entry yet: then the last one of all tells.
  const before = first < 0 ? kept.at(-1) : kept[first - 1]
  return earlier > 0 && !(before && (before.step ?? 0) < step)
}

/** How much a step took. Nothing when the start of the work is missing, because then it would be too little. */
function factsOf(work: WorkItem[], missing: boolean): string {
  const calls = work.filter((w) => w.kind === 'did'), first = work[0]
  if (missing || !first || !calls.length) return ''
  const end = Math.max(...work.map((w) => (w.kind === 'did' ? w.endedAt : undefined) ?? w.at))
  return `${calls.length} tool call${calls.length === 1 ? '' : 's'}, ${formatDuration(end - first.at)}`
}

/** The agent's own list. The step it is on is open and moves along with it, until the user opens another one or closes it. */
export function Steps({ round, opens, found }: { round: RoundDetails; /** Whether there is a log to show the work from. */ opens: boolean; found: string[] }) {
  const { steps, current } = round.checklist!, over = isOver(round.status), id = useId()
  /** The name counts, because a new plan can put the step in another place or leave it out. Without a choice, the step that the agent is on is open. */
  const [chosen, setChosen] = useState<{ step: number; name: string } | 'none'>()
  /** In a run that was over from the start, all are closed at first: its result matters more. */
  const follows = useRef(false)
  if (!over) follows.current = true
  const reached = round.status === 'finished' ? steps.length : current
  const place = typeof chosen !== 'object' ? undefined : steps[chosen.step - 1] === chosen.name ? chosen.step : steps.indexOf(chosen.name) + 1
  /** A new plan has left it out, or put it after the current one. */
  const isGone = place !== undefined && (place === 0 || place > reached)
  const open = !opens || chosen === 'none' ? 0 : place && !isGone ? place : follows.current ? current : 0
  const box = useRef<HTMLOListElement>(null), byUser = useRef(false)
  const choose = (step: number) => { byUser.current = true; setChosen(step === open ? 'none' : step === current && follows.current ? undefined : { step, name: steps[step - 1]! }) }
  useLayoutEffect(() => {
    if (byUser.current) box.current?.querySelector('[data-open="true"]')?.scrollIntoView?.({ block: 'nearest' })
    byUser.current = false
  }, [chosen])
  // A later plan that brings the step back must not open it by itself.
  useLayoutEffect(() => { if (isGone) setChosen(undefined) }, [isGone])

  return (
    <ol className="steps" ref={box}>
      {steps.map((name, i) => {
        const step = i + 1, state = round.status === 'finished' || step < current ? 'done' : step === current ? 'current' : 'next'
        const work = round.work.filter((w) => w.step === step), missing = lacksStart(round, step, found), isOpen = step === open
        const facts = state === 'done' ? factsOf(work, missing) : ''
        const inside = <><Name of={name} /> <span>{facts && <span className="amount">{facts} </span>}<span className="state">{state === 'done' ? 'done' : state === 'next' ? 'to do' : over ? 'stopped here' : 'now'}</span></span></>
        return (
          <li key={`${i} ${name}`} data-state={state} data-open={isOpen}>
            {opens && state !== 'next' ? <button type="button" aria-expanded={isOpen} aria-controls={isOpen ? `${id}-${step}` : undefined} onClick={() => choose(step)}>{inside}</button> : <div>{inside}</div>}
            {isOpen && (
              <div className="walk" id={`${id}-${step}`} role="group" aria-label={`Step ${step}`} tabIndex={-1}>
                <Walk work={work} current={step === current} over={over} missing={missing} thinking={step === current && round.status === 'working' && !isBusy(work)} />
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}
