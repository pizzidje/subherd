import { AGENT_WROTE, CHECK_IT, type AgentLessons, type FeedbackItem, type FeedbackLabel } from '@subherd/engine/browser'
import { useEffect, useId, useRef, useState } from 'react'
import type { Bridge } from './bridge.js'
import type { Look } from './mascots/looks.js'
import { Mascot } from './mascots/Mascot.js'
import { Name } from './Name.js'

const LABELS: FeedbackLabel[] = ['This run', 'Instructions', 'Keep or discard']

interface ItemProps { item: FeedbackItem; look: Look; onEvidence(runId: string, callIds: string[]): void; onDismiss(): void }

function Item({ item, look, onEvidence, onDismiss }: ItemProps) {
  const { agentType, what, todo, evidence, fromAgent } = item
  const id = useId()
  return (
    <li>
      <Mascot look={look} pose="working" scale={1.5} still />
      <div>
        <p className="name"><Name of={agentType} /></p>
        <p id={id}>{fromAgent && <><span className="quiet">{AGENT_WROTE}</span> </>}{fromAgent ? <bdi>{what}</bdi> : <Name of={what} />}</p>
        {fromAgent && <p className="quiet">{CHECK_IT}</p>}
        <p className="quiet"><Name of={todo} /></p>
        <div className="actions">
          {evidence.length > 1 && <span className="quiet">Evidence</span>}
          {evidence.map(({ runId, callIds }, i) => <button key={runId} type="button" aria-describedby={id} onClick={() => onEvidence(runId, callIds)}>{evidence.length > 1 ? `Run ${i + 1}` : fromAgent ? 'Show the run' : 'Evidence'}</button>)}
          <button type="button" className="plain" aria-describedby={id} onClick={onDismiss}>Dismiss</button>
        </div>
      </div>
    </li>
  )
}

/** What an improvement agent wrote down about each agent. */
function Lessons({ of }: { of: AgentLessons[] }) {
  const kinds = [['strength', 'Does well'], ['weakness', 'To improve']] as const
  return (
    <section aria-label="Lessons" className="lessons">
      <h2>Lessons</h2>
      <p className="quiet">From your improvement agent. You can read them here, not change them.</p>
      {of.map(({ agentType, score, lessons }) => (
        <div key={agentType}>
          <h3><Name of={agentType} /></h3>
          {score && <p>{score.average.toFixed(1)} of 5 on average, from {score.count} score{score.count === 1 ? '' : 's'}</p>}
          {kinds.map(([kind, title]) => {
            const found = lessons.filter((l) => l.kind === kind)
            return found.length > 0 && <div key={kind}><p className="quiet">{title}</p><ul>{found.map((l, i) => <li key={`${i} ${l.text}`}><bdi>{l.text}</bdi></li>)}</ul></div>
          })}
        </div>
      ))}
    </section>
  )
}

interface Props {
  bridge: Bridge; /** Another choice is worth another look at the lessons. */ hideBuiltIn: boolean; items: FeedbackItem[]; lookFor(agentType: string): Look
  onEvidence(runId: string, callIds: string[]): void
  /** False when it could not be saved. */
  onDismiss(itemId: string, dismissed: boolean): Promise<boolean>
}

/** What to improve or reconsider. */
export function Feedback({ bridge, hideBuiltIn, items, lookFor, onEvidence, onDismiss }: Props) {
  const view = useRef<HTMLDivElement>(null)
  const [gone, setGone] = useState<FeedbackItem>()
  const [lessons, setLessons] = useState<AgentLessons[]>([])
  useEffect(() => {
    let left = false
    bridge.getLessons().then((l) => { if (!left) setLessons(l) }, () => {})
    return () => { left = true }
  }, [bridge, hideBuiltIn])
  const dismiss = async (item: FeedbackItem) => { if (await onDismiss(item.id, true)) setGone(item) }
  const undo = async () => {
    if (!gone || !await onDismiss(gone.id, false)) return
    setGone(undefined)
    view.current?.focus()
  }
  return (
    <div className="feedback" ref={view} tabIndex={-1}>
      {gone && <p className="undo" role="status" key={gone.id}><span>{gone.fromAgent ? `Dismissed. ${AGENT_WROTE}` : 'Dismissed:'} {gone.fromAgent ? <bdi>{gone.what}</bdi> : <Name of={gone.what} />}</span> <button type="button" autoFocus onClick={() => { void undo() }}>Undo</button></p>}
      {!items.length && <p className="empty">Nothing to improve right now.</p>}
      {LABELS.map((label) => {
        const found = items.filter((i) => i.label === label)
        return found.length > 0 && (
          <section key={label} aria-label={label}>
            <h2>{label}</h2>
            <ul>{found.map((i) => <Item key={i.id} item={i} look={lookFor(i.agentType)} onEvidence={onEvidence} onDismiss={() => { void dismiss(i) }} />)}</ul>
          </section>
        )
      })}
      {lessons.length > 0 && <Lessons of={lessons} />}
    </div>
  )
}
