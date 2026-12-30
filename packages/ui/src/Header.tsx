import { formatTokens, type Board, type Settings } from '@subherd/engine/browser'
import { runningText } from './card-text.js'

export function Header({ board, settings, platform, stale }: { board: Board | undefined; settings: Settings; platform: string; /** The numbers are old. */ stale: boolean }) {
  const { running, hidden } = runningText(board, settings)
  return (
    <header className="top" data-platform={platform}>
      <span className="running" data-stale={stale}><strong>{running}</strong>{hidden && <span className="quiet">{hidden}</span>}</span>
      {board && <span className="today">Today at least {formatTokens(board.today.tokens)} tokens</span>}
    </header>
  )
}
