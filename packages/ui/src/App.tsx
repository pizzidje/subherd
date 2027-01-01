import { byName, DEFAULT_SETTINGS, type BoardProject, type Card as CardData, type Rating, type Settings as SettingsData, type SettingsPatch } from '@subherd/engine/browser'
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AddonOffer } from './AddonOffer.js'
import type { Bridge, Connection } from './bridge.js'
import { Card } from './Card.js'
import { clean } from './card-text.js'
import { Details } from './Details.js'
import { ErrorScreen } from './ErrorScreen.js'
import { Feedback } from './Feedback.js'
import { Header } from './Header.js'
import { History, nameOf, useHistory } from './History.js'
import { lookOf, looksFor, type Look } from './mascots/looks.js'
import { Mascot } from './mascots/Mascot.js'
import { LimitQuestion } from './LimitQuestion.js'
import { Mascots } from './Mascots.js'
import { Name } from './Name.js'
import { HideBuiltIn, Settings } from './Settings.js'
import { SidePanel, ViewBar, VIEWS, type ProjectRow, type View } from './Sidebar.js'
import './theme.css'
import { useBoard } from './useBoard.js'

/** With more running agents than this, cards shrink. */
const FIT = 12
/** In a narrower window the side panel starts folded. */
const ROOM_FOR_PANEL = 1_000

const CARDS = '.card, .worker, .run'

function moveFocus(e: KeyboardEvent<HTMLElement>): void {
  if (e.altKey || e.ctrlKey || e.metaKey || !(e.target instanceof HTMLElement) || !e.target.matches(CARDS)) return
  const cards = [...e.currentTarget.querySelectorAll<HTMLElement>(CARDS)]
  const at = cards.indexOf(e.target)
  const here = e.target.getBoundingClientRect()
  /** The card in the next row up or down whose middle is nearest. */
  const inRow = (down: boolean) => {
    const beyond = cards.map((c) => ({ c, r: c.getBoundingClientRect() })).filter(({ r }) => (down ? r.top >= here.bottom : r.bottom <= here.top))
    const row = down ? Math.min(...beyond.map(({ r }) => r.top)) : Math.max(...beyond.map(({ r }) => r.top))
    return beyond.filter(({ r }) => r.top === row).sort((a, b) => Math.abs(a.r.left - here.left) - Math.abs(b.r.left - here.left))[0]?.c
  }
  const keys: Record<string, () => HTMLElement | undefined> = {
    ArrowRight: () => cards[at + 1], ArrowLeft: () => cards[at - 1], ArrowDown: () => inRow(true), ArrowUp: () => inRow(false), Home: () => cards[0], End: () => cards.at(-1),
  }
  const to = keys[e.key]?.()
  if (!to) return
  e.preventDefault()
  to.focus()
}

interface ProjectProps { project: BoardProject; looks: Map<string, Look>; small: boolean; now: number; still: boolean; onOpen(id: string): void; onRate(id: string, rating: Rating | null): void }

function Project({ project, looks, small, now, still, onOpen, onRate }: ProjectProps) {
  const [open, setOpen] = useState(false)
  const { name, path, running, finished, finishedCount } = project
  const show = (cards: CardData[], over: boolean) => (
    <div className={small || over ? 'cards small' : 'cards'}>
      {cards.map((c) => <Card key={c.id} card={c} look={looks.get(c.agentType)!} small={small || over} now={c.over ? 0 : now} still={still || over} onOpen={onOpen} onRate={over ? onRate : undefined} />)}
    </div>
  )
  return (
    <section aria-label={clean(name)}>
      <h2 title={clean(path)}><Name of={name} /></h2>
      {running.length > 0 && show(running, false)}
      {finishedCount > 0 && (
        <>
          <button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>Finished ({finishedCount})</button>
          {open && show(finished, true)}
          {open && finishedCount > finished.length && <p className="more">{finishedCount - finished.length} more in History</p>}
        </>
      )}
    </section>
  )
}

function projectsOf(history: ReturnType<typeof useHistory>): ProjectRow[] {
  const rows = new Map<string, ProjectRow>()
  for (const { project } of Array.isArray(history) ? history : []) {
    const row = rows.get(project) ?? { path: project, name: nameOf(project), count: 0 }
    row.count++
    rows.set(project, row)
  }
  return [...rows.values()].sort(byName)
}

/** Every agent the app knows, so each can have its own limit and mascot. */
const agentsOf = (cards: CardData[], history: ReturnType<typeof useHistory>, { agentTokenLimits, mascots }: SettingsData): string[] =>
  [...new Set([...cards, ...(Array.isArray(history) ? history : [])].map((r) => r.agentType).concat(Object.keys(agentTokenLimits), Object.keys(mascots)))].sort((a, b) => a.localeCompare(b))

/** Where the user was, for a home of the screens that is unloaded while it is hidden. */
export interface Memory { read(): { view?: View; opened?: string }; write(v: { view: View; opened?: string }): void }

/** The run whose details are open, with the calls to point out in it. It is interrupted when the connection was lost while it was open. */
interface Opened { id: string; highlight?: string[]; fromOutside?: boolean; interrupted?: boolean }

/** Checks each part, because a memory may be from another version. */
function recall(memory: Memory | undefined): { view: View; opened?: Opened } {
  const { view, opened } = memory?.read() ?? {}
  return { view: view !== undefined && Object.hasOwn(VIEWS, view) ? view : 'agents', opened: typeof opened === 'string' ? { id: opened } : undefined }
}

export function App({ bridge, memory, children }: { bridge: Bridge; memory?: Memory; children?: ReactNode }) {
  const [start] = useState(() => recall(memory))
  const [connection, setConnection] = useState<Connection>('starting')
  const [refusal, setRefusal] = useState<string>()
  const [view, setView] = useState(start.view)
  const [panel, setPanel] = useState(() => window.innerWidth >= ROOM_FOR_PANEL)
  const [filter, setFilter] = useState('')
  const [saved, setSaved] = useState<SettingsData>()
  const [saveFailed, setSaveFailed] = useState(false)
  const [opened, setOpened] = useState(start.opened)
  const lost = connection === 'lost'
  const { board, now } = useBoard(bridge, lost)
  useEffect(() => bridge.onConnection((next, problem) => {
    setConnection(next)
    setRefusal(problem)
    // Details take the focus when they open. They come back by themselves only when that takes the keyboard from nobody.
    const comeBack = document.hasFocus()
    setOpened((o) => {
      if (next === 'lost') return o && { ...o, interrupted: true }
      if (!o?.interrupted) return o
      return comeBack ? { ...o, interrupted: false } : undefined
    })
  }), [bridge])
  useEffect(() => bridge.onSettings(setSaved), [bridge])
  const [addonProblem, setAddonProblem] = useState<string>()
  useEffect(() => bridge.onAddonProblem?.(setAddonProblem), [bridge])
  const settings = saved ?? DEFAULT_SETTINGS
  const { hideBuiltIn, mascots } = settings
  /** Says so when something could not be saved. */
  const save = useCallback((saving: Promise<void>) => saving.then(() => true, () => false).then((ok) => { setSaveFailed(!ok); return ok }), [])
  const change = useCallback((patch: SettingsPatch) => { void save(bridge.changeSettings(patch)) }, [bridge, save])
  const rate = useCallback((id: string, rating: Rating | null) => save(bridge.rate(id, rating)), [bridge, save])
  // Details can't show while the connection is lost, and must not open by themselves when it returns.
  const open = useCallback((id: string, highlight?: string[]) => { if (!lost) setOpened({ id, highlight }) }, [lost])
  const openRun = useCallback((id: string) => open(id), [open])
  /** From the details of another run: where the user came from stays the same. */
  const openNested = useCallback((id: string) => setOpened((from) => ({ id, fromOutside: from?.fromOutside })), [])
  useEffect(() => bridge.onOpenRun?.((id) => setOpened({ id, fromOutside: true })), [bridge])
  useEffect(() => bridge.onOpenSettings?.(() => { setOpened(undefined); setView('settings') }), [bridge])
  const openedId = opened?.id
  useEffect(() => { memory?.write({ view, ...(openedId === undefined ? {} : { opened: openedId }) }) }, [memory, view, openedId])
  const cards = useMemo(() => board?.projects.flatMap((p) => [...p.running, ...p.finished]) ?? [], [board])
  const history = useHistory(bridge, view === 'history' || view === 'settings', connection === 'live', cards)
  const pastProjects = useMemo(() => projectsOf(history), [history])
  const close = useCallback(() => setOpened(undefined), [])

  // A project leaves the board when its last agents do; showing nothing then would look broken.
  const visible = useMemo(() => (board?.projects ?? []).map((p) => {
    if (!hideBuiltIn) return p
    const finished = p.finished.filter((c) => !c.isBuiltIn)
    return { ...p, running: p.running.filter((c) => !c.isBuiltIn), finished, finishedCount: p.finishedCount - (p.finished.length - finished.length) }
  }).filter((p) => p.running.length || p.finished.length), [board, hideBuiltIn])
  const rows: ProjectRow[] = view === 'history' ? pastProjects : visible.map((p) => ({ path: p.path, name: p.name, count: p.running.filter((c) => !c.over).length }))
  const project = rows.some((p) => p.path === filter) ? filter : ''
  const shown = useMemo(() => visible.filter((p) => !project || p.path === project), [visible, project])
  // Running agents choose their colours first, so a finished one never changes how they look.
  const types = JSON.stringify([...shown.flatMap((p) => p.running), ...shown.flatMap((p) => p.finished)].map((c) => c.agentType))
  const looks = useMemo(() => looksFor(JSON.parse(types) as string[], mascots), [types, mascots])
  const lookFor = useCallback((type: string) => looks.get(type) ?? lookOf(type, Object.hasOwn(mascots, type) ? mascots[type] : undefined), [looks, mascots])
  const running = shown.reduce((n, p) => n + p.running.length, 0)
  const hidden = hideBuiltIn ? (board?.projects ?? []).filter((p) => !project || p.path === project).flatMap((p) => p.running.filter((c) => c.isBuiltIn && !c.over)) : []
  const stale = connection === 'restarting' || connection === 'failed' || lost
  const openedCard = opened === undefined ? undefined : cards.find((c) => c.id === opened.id)

  return (
    <>
      <Header board={board} settings={settings} platform={bridge.platform} stale={stale} />
      <div className="body">
        <ViewBar view={view} feedback={board?.feedback.length ?? 0} onView={(v) => { if (v === view) setPanel(!panel); else setView(v) }} />
        {panel && view !== 'settings' && view !== 'feedback' && (
          <SidePanel title={VIEWS[view].name} projects={rows} total={rows.reduce((n, p) => n + p.count, 0)} project={project} onProject={setFilter}>
            {view !== 'history' && <HideBuiltIn settings={settings} onChange={change} />}
            {children}
          </SidePanel>
        )}
        <div className="content">
          {connection === 'restarting' && <p className="notice" role="status">Reconnecting. These numbers may be out of date.</p>}
          {connection === 'failed' && refusal !== undefined && <p className="notice" role="alert">{refusal}</p>}
          {connection === 'failed' && refusal === undefined && <div className="notice" role="alert"><span>The dashboard stopped reading your logs</span> <button type="button" onClick={() => bridge.retry()}>Try again</button></div>}
          {lost && <p className="notice" role="alert">{bridge.lost}</p>}
          {saveFailed && <p className="notice" role="alert">Could not save that change. Try again.</p>}
          {board?.problems.map((p) => <p className="notice" role="status" key={p}>{clean(p)}</p>)}
          <main data-stale={stale} onKeyDown={moveFocus}>
            <ErrorScreen key={view}>
              {view === 'history' && <History key={project} runs={history} project={project} onOpen={openRun} />}
              {board && view === 'feedback' && <Feedback bridge={bridge} hideBuiltIn={hideBuiltIn} items={board.feedback} lookFor={lookFor} onEvidence={open} onDismiss={(id, dismissed) => save(bridge.dismiss(id, dismissed))} />}
              {view === 'settings' && <Settings settings={settings} known={saved !== undefined} agents={agentsOf(cards, history, settings)} version={bridge.version} removeCommand={bridge.removeCommand} typeIn={bridge.typeIn} notifies={bridge.notifies === true} onChange={change}>{board && board.offersAddon && <AddonOffer command={bridge.addonCommand} typeIn={bridge.typeIn} problem={addonProblem} />}</Settings>}
              {!board && connection !== 'failed' && !lost && (view === 'agents' || view === 'mascots' || view === 'feedback') && <p className="empty">Reading your logs</p>}
              {board && view === 'mascots' && <Mascots cards={shown.flatMap((p) => p.running)} hidden={hidden} looks={looks} still={stale} onOpen={openRun} />}
              {board && view === 'agents' && saved && !saved.limitAsked && saved.tokenLimit === null && !Object.keys(saved.agentTokenLimits).length && <LimitQuestion stops={saved.stopAtLimit} onChange={change} />}
              {board && view === 'agents' && !running && (
                <div className="empty">
                  <Mascot look={lookOf('general-purpose')} pose="quiet" scale={3} still />
                  <p>{hidden.length ? 'Only hidden built-in agents are running.' : 'No subagents running. Start one in Claude Code and it appears here.'}</p>
                </div>
              )}
              {view === 'agents' && shown.map((p) => <Project key={p.path} project={p} looks={looks} small={running > FIT} now={now} still={stale} onOpen={openRun} onRate={rate} />)}
              {view === 'agents' && board && board.offersAddon && saved && !saved.addonOfferClosed && <AddonOffer command={bridge.addonCommand} typeIn={bridge.typeIn} problem={addonProblem} onClose={() => change({ addonOfferClosed: true })} />}
            </ErrorScreen>
          </main>
        </div>
      </div>
      {/* The details would cover the message, and look live. */}
      {opened !== undefined && !lost && <Details bridge={bridge} runId={opened.id} fromOutside={opened.fromOutside ?? false} starting={!board && connection !== 'failed'} highlight={opened.highlight} lookFor={lookFor} status={openedCard?.status} detailsAt={board?.detailsAt} onRate={rate} onOpen={openNested} onClose={close} />}
    </>
  )
}
