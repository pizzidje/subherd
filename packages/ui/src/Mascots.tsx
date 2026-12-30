import type { Card } from '@subherd/engine/browser'
import { clean } from './card-text.js'
import { poseOf, type Look } from './mascots/looks.js'
import { Mascot } from './mascots/Mascot.js'
import { Name } from './Name.js'

/** With more than this many at work, mascots shrink. */
const FIT = 6

/** The mascots of the agents that are working right now, and what each one does. One that has just finished stays for a moment. */
export function Mascots({ cards, hidden, looks, still, onOpen }: { cards: Card[]; /** The running agents that the user hides. */ hidden: Card[]; looks: Map<string, Look>; still: boolean; onOpen(id: string): void }) {
  const isWorking = (c: Card) => poseOf(c.status) === 'working', working = cards.filter((c) => isWorking(c) || c.over)
  if (!working.length) return <p className="empty">{hidden.some(isWorking) ? 'Only hidden built-in agents are working right now.' : 'No agent is working right now.'}</p>
  return (
    <div className="workers">
      {working.map((c) => (
        <button key={c.id} type="button" className="worker" data-run={c.id} aria-label={[c.agentType, c.activity, c.action ?? ''].map(clean).filter(Boolean).join(', ')} onClick={() => onOpen(c.id)}>
          <Mascot look={looks.get(c.agentType)!} pose={poseOf(c.status)} scale={working.length > FIT ? 3 : 4} still={still} />
          <Name className="name" of={c.agentType} />
          <Name className="activity" of={c.activity} />
          {c.action && <Name className="action" of={c.action} />}
        </button>
      ))}
    </div>
  )
}
