import type { Card as CardData, Rating } from '@subherd/engine/browser'
import { memo } from 'react'
import { cardText } from './card-text.js'
import { Gauge } from './Gauge.js'
import { poseOf, type Look } from './mascots/looks.js'
import { Mascot } from './mascots/Mascot.js'
import { StatusMark } from './StatusMark.js'
import { Thumbs } from './Thumbs.js'

interface Props { card: CardData; look: Look; small: boolean; now: number; still?: boolean; onOpen(id: string): void; onRate?(id: string, rating: Rating | null): void }

export const Card = memo(function Card({ card, look, small, now, still = false, onOpen, onRate }: Props) {
  const { status, progress } = card
  const { name, activity, notes, tokens, time, label } = cardText(card, now)

  const button = (
    <button type="button" className={small ? 'card small' : 'card'} data-run={card.id} data-status={status} data-over={card.over} aria-label={label} onClick={() => onOpen(card.id)}>
      <span className="stage">
        <Gauge progress={progress} status={status} still={still} />
        <Mascot look={look} pose={poseOf(status)} scale={small ? 1.5 : 2} still={still} />
      </span>
      <bdi className="name">{name}</bdi>
      <bdi className="activity">{activity}</bdi>
      {notes.length > 0 && <span className="notes">{notes.map(({ text, warning }) => <span key={text} data-warning={warning}>{text}</span>)}</span>}
      <span className="foot"><StatusMark status={status} /><span className="numbers"><span>{tokens}</span><span>{small ? time.split(' ')[0] : time}</span></span></span>
    </button>
  )
  // Beside the card, because a button can't hold other buttons.
  return card.over && onRate ? <div className="rated">{button}<Thumbs name={name} rating={card.rating} onRate={(r) => onRate(card.id, r)} /></div> : button
})
