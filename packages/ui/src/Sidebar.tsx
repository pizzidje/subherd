import type { ReactNode } from 'react'
import { clean } from './card-text.js'
import { Name } from './Name.js'

/** Every view, in the order of the icon bar, with its icon as lines on a grid of 24. */
export const VIEWS = {
  agents: { name: 'Agents', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  mascots: { name: 'Mascots', icon: 'M5 10V4l4 3h6l4-3v6c1 6-2 10-7 10S4 16 5 10zM9.5 12v.5M14.5 12v.5M10.5 16h3' },
  feedback: { name: 'Feedback', icon: 'M9 18h6M10 21h4M9 15c-1.9-1-3-2.9-3-5a6 6 0 0 1 12 0c0 2.1-1.1 4-3 5z' },
  history: { name: 'History', icon: 'M12 3.5a8.5 8.5 0 1 1 0 17a8.5 8.5 0 0 1 0-17zM12 7.5V12l3 2' },
  settings: { name: 'Settings', icon: 'M4 7h9M17 7h3M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M4 17h3M11 17h9M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0' },
} as const satisfies Record<string, { name: string; icon: string }>
export type View = keyof typeof VIEWS

/** The narrow bar of icons on the left. */
export function ViewBar({ view, feedback, onView }: { view: View; /** How many items there are. */ feedback: number; onView(view: View): void }) {
  const labelOf = (v: View) => (v === 'feedback' && feedback ? `${VIEWS[v].name}, ${feedback} item${feedback === 1 ? '' : 's'}` : VIEWS[v].name)
  return (
    <nav className="views" aria-label="Views">
      {(Object.keys(VIEWS) as View[]).map((v) => (
        <button key={v} type="button" aria-label={labelOf(v)} title={VIEWS[v].name} aria-current={v === view ? 'page' : undefined} onClick={() => onView(v)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={VIEWS[v].icon} /></svg>
          {v === 'feedback' && feedback > 0 && <span className="badge">{feedback}</span>}
        </button>
      ))}
    </nav>
  )
}

export interface ProjectRow { path: string; name: string; count: number }
interface PanelProps { title: string; projects: ProjectRow[]; total: number; project: string; onProject(path: string): void; children?: ReactNode }

/** What to show in the view beside it. */
export function SidePanel({ title, projects, total, project, onProject, children }: PanelProps) {
  const row = (path: string, name: string, count: number) => (
    <button key={path} type="button" title={clean(path) || undefined} aria-pressed={path === project} onClick={() => onProject(path)}><Name of={name} /><span>{count}</span></button>
  )
  return (
    <aside className="panel" aria-label={title}>
      <h2>{title}</h2>
      <div role="group" aria-label="Projects">
        <h3>Projects</h3>
        {row('', 'All projects', total)}
        {projects.map((p) => row(p.path, p.name, p.count))}
      </div>
      {children}
    </aside>
  )
}
