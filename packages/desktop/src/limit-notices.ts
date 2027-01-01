import { formatCount, TIMES_USUAL_USE, totalOf, type Card } from '@subherd/engine/browser'
import type { Shown } from '@subherd/host/protocol'
import { clean } from '../../ui/src/card-text.js'

/** What the computer shows, also on a locked screen: only the agent's name and numbers, never its task. */
export interface Notice { title: string; body: string; /** The run to open. Nothing when it is about several. */ runId?: string }

const LONGEST_NAME = 40
/** More than these at once become one. */
const MOST_AT_ONCE = 3
/** An older run can come back onto the board, when its session goes on or other agents end. That is no news. */
const NEWS_FOR = 60_000

/** What is known of a run. */
interface Told { /** The highest limit that it was over, so that a raised one counts again and a lowered one doesn't. */ limit: number; usual: boolean; /** Whether its usual use was known when it was last looked at. */ couldTell: boolean }

const isOverUsual = (card: Card): boolean => card.usual !== null && totalOf(card.roundTokens) >= card.usual * TIMES_USUAL_USE

function noticeFor(card: Card): Notice {
  const name = clean(card.agentType), who = name.length > LONGEST_NAME ? `${name.slice(0, LONGEST_NAME)}…` : name || 'An agent', { overLimit } = card
  if (overLimit === null) return { runId: card.id, title: `${who} uses more than usual`, body: `${formatCount(totalOf(card.roundTokens))} tokens so far. It normally uses about ${formatCount(card.usual!)}.` }
  return { runId: card.id, title: `${who} passed your ${formatCount(overLimit)} limit`, body: `It has used ${formatCount(totalOf(card.tokens))} tokens${card.stoppedAtLimit ? ' and was stopped.' : '.'}` }
}

/** Finds the runs that have just used too much. Each gives one notice for a limit and one for its usual use, however often it is looked at. */
export class LimitNotices {
  private known?: Map<string, Told>

  /** Has to see every board, also when nothing is going to be shown, or old news would come later. */
  look({ board, settings }: Shown, now = Date.now()): Notice[] {
    if (!board || !settings) return []
    const first = !this.known, known = this.known ??= new Map<string, Told>()
    const news = board.projects.flatMap((p) => [...p.running, ...p.finished]).filter((card) => {
      // Two sessions can have an agent with the same ID.
      const key = `${card.sessionId} ${card.id}`, before = known.get(key) ?? { limit: 0, usual: false, couldTell: true }, limit = card.overLimit ?? 0, usual = isOverUsual(card)
      known.set(key, { limit: Math.max(before.limit, limit), usual: before.usual || usual, couldTell: card.usual !== null })
      // Passing the limit says more than using a lot, so the other then says nothing new. And it is no news when only the usual use has become known, as after the first start.
      const isNew = limit > 0 ? limit > before.limit : usual && !before.usual && before.couldTell
      return isNew && !(settings.hideBuiltIn && card.isBuiltIn) && (card.endedAt === null || now - card.endedAt < NEWS_FOR)
    })
    // What was there when the app started is on the screen already.
    if (first || !settings.notify) return []
    if (news.length > MOST_AT_ONCE) return [{ title: `${news.length} agents use a lot of tokens`, body: 'They passed your limit, or what they normally use.' }]
    return news.map(noticeFor)
  }
}
