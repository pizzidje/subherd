import { APP_ID, APP_NAME, RELEASES, type MascotChoice, type Settings as SettingsData, type SettingsPatch } from '@subherd/engine/browser'
import { useId, useState, type ReactNode } from 'react'
import { clean } from './card-text.js'
import { CommandLine } from './CommandLine.js'
import { ACTIVITIES } from './mascots/activities.js'
import { BODIES } from './mascots/bodies.js'
import { ACCESSORIES, COLOURS, lookOf } from './mascots/looks.js'
import { Mascot } from './mascots/Mascot.js'

type OnChange = (patch: SettingsPatch) => void

/** A number of tokens as people write it. Null means no limit, undefined means it can't be read. */
export function parseLimit(text: string): number | null | undefined {
  const plain = text.replace(/\s/g, '')
  if (!plain) return null
  const [, digits, unit] = /^(\d{1,3}(?:[.,]\d{3})+|\d+[.,]\d{1,2}(?=[km])|\d+)([km]?)$/i.exec(plain) ?? []
  if (!digits) return undefined
  const number = /[.,]\d{1,2}$/.test(digits) ? Number(digits.replace(',', '.')) : Number(digits.replace(/[.,]/g, ''))
  const tokens = Math.round(number * ({ k: 1_000, m: 1_000_000 }[unit!.toLowerCase()] ?? 1))
  return tokens > 0 && Number.isSafeInteger(tokens) ? tokens : undefined
}

export function LimitField({ label, hint, value, onSave }: { label: string; hint: string; value: number | null; onSave(limit: number | null): void }) {
  const [typed, setTyped] = useState<string>()
  const [wrong, setWrong] = useState(false)
  const id = useId()
  const save = () => {
    if (typed === undefined) return
    const limit = parseLimit(typed)
    setWrong(limit === undefined)
    if (limit === undefined) return
    setTyped(undefined)
    if (limit !== value) onSave(limit)
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" inputMode="numeric" autoComplete="off" placeholder="No limit" aria-invalid={wrong} aria-describedby={`${id}-hint`} value={typed ?? value?.toLocaleString('en') ?? ''}
        onChange={(e) => setTyped(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
      <p id={`${id}-hint`} className={wrong ? 'wrong' : 'quiet'}>{wrong ? 'Use a number such as 200k or 1.5M, or leave it empty.' : hint}</p>
    </div>
  )
}

export const HideBuiltIn = ({ settings, onChange }: { settings: SettingsData; onChange: OnChange }) => (
  <label className="switch"><input type="checkbox" checked={settings.hideBuiltIn} onChange={(e) => onChange({ hideBuiltIn: e.target.checked })} /> Hide built-in agents</label>
)

const PARTS: [keyof MascotChoice, string, readonly string[]][] = [
  ['body', 'Animal', Object.keys(BODIES)], ['colour', 'Colour', Object.keys(COLOURS)], ['accessory', 'Wears', ACCESSORIES], ['activity', 'Busy with', Object.keys(ACTIVITIES)],
]
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

function OneAgent({ agent, settings, onChange }: { agent: string; settings: SettingsData; onChange: OnChange }) {
  const chosen = Object.hasOwn(settings.mascots, agent) ? settings.mascots[agent] : undefined
  const look = lookOf(agent, chosen)
  return (
    <>
      <LimitField label={`Token limit for ${clean(agent)}`} hint="Leave it empty to use the general limit." value={Object.hasOwn(settings.agentTokenLimits, agent) ? settings.agentTokenLimits[agent]! : null} onSave={(limit) => onChange({ agentTokenLimits: { [agent]: limit } })} />
      <div className="mascot-choice">
        <span className="stand"><Mascot look={look} pose="working" scale={4} /></span>
        <div>
          {PARTS.map(([part, label, names]) => (
            <label key={part}>{label} <select value={look[part]} onChange={(e) => onChange({ mascots: { [agent]: { ...chosen, [part]: e.target.value } } })}>{names.map((n) => <option key={n} value={n}>{capital(n)}</option>)}</select></label>
          ))}
          {chosen && <button type="button" onClick={() => onChange({ mascots: { [agent]: null } })}>Use the original</button>}
        </div>
      </div>
    </>
  )
}

/** The address is text to copy: the app opens no links. */
export const About = ({ version, releases = RELEASES }: { version: string; releases?: string }) => (
  <section aria-label="About">
    <h2>About</h2>
    <p>{APP_NAME} {version}</p>
    {releases && <><p className="quiet">New versions appear here:</p><CommandLine command={releases} name="the address" /></>}
    <p className="quiet">Unofficial, free and open source. It works with Claude Code but is not made by Anthropic. This app only reads Claude Code's files on this computer, keeps its own data in a folder of its own, and sends nothing anywhere. Only the plugin talks to agents.</p>
  </section>
)

/** What happens when an agent passes its limit. `id` names the text that explains the stop. */
export function StopSwitch({ on, disabled, onChange }: { on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  const about = useId()
  return (
    <>
      <label className="switch"><input type="checkbox" checked={on} disabled={disabled} aria-describedby={about} onChange={(e) => onChange(e.target.checked)} /> Stop an agent that passes its limit</label>
      <p id={about} className="quiet">It ends after the step that it is on, so it can go a little over. What it has done so far stays. Your session and the other agents go on. This needs the newest version of the plugin, and Node 22.12 or later. Without them you only get the warning.</p>
    </>
  )
}

interface SettingsProps { settings: SettingsData; /** False until the settings have come. Then nobody knows whether the help is on. */ known: boolean; agents: string[]; version: string; removeCommand: string; typeIn: string; /** Whether this home of the screens can show notifications. */ notifies: boolean; onChange: OnChange; children?: ReactNode }

/** `children` is the offer to install the add-on, while it is still useful. */
export function Settings({ settings, known, agents, version, removeCommand, typeIn, notifies, onChange, children }: SettingsProps) {
  const [picked, setPicked] = useState('')
  const agent = agents.includes(picked) ? picked : agents[0]
  const aboutNotes = useId()
  return (
    <div className="settings">
      <section aria-label="All agents">
        <h2>All agents</h2>
        <LimitField label="Token limit for one run" hint="A card warns you when its run passes this. Tokens read from the cache count too, so a long run can reach millions." value={settings.tokenLimit} onSave={(tokenLimit) => onChange({ tokenLimit, limitAsked: true })} />
        <StopSwitch on={settings.stopAtLimit} disabled={!known} onChange={(stopAtLimit) => onChange({ stopAtLimit })} />
        {notifies && <label className="switch"><input type="checkbox" checked={settings.notify} disabled={!known} onChange={(e) => onChange({ notify: e.target.checked })} /> Show a notification when an agent passes its limit, or uses 3 times its usual tokens</label>}
        <HideBuiltIn settings={settings} onChange={onChange} />
      </section>
      <section aria-label="One agent">
        <h2>One agent</h2>
        {agent === undefined ? <p className="quiet">Agents appear here after their first run.</p> : (
          <>
            <label className="field">Agent <select value={agent} onChange={(e) => setPicked(e.target.value)}>{agents.map((a) => <option key={a} value={a}>{clean(a)}</option>)}</select></label>
            <OneAgent key={agent} agent={agent} settings={settings} onChange={onChange} />
          </>
        )}
      </section>
      <section aria-label="Help for agents">
        <h2>Help for agents</h2>
        <label className="switch"><input type="checkbox" checked={settings.agentNotes} disabled={!known} aria-describedby={aboutNotes} onChange={(e) => onChange({ agentNotes: e.target.checked })} /> Help agents while they work</label>
        <p id={aboutNotes} className="quiet">An agent whose call keeps failing gets a short note, and says at the end what would have prevented it. This uses a few of your own tokens in every run, and some more when there is trouble. It needs the plugin, and Node 22.12 or later.</p>
        <p className="quiet">The plugin is the same add-on that gives agents their checklist. Only this help, the checklist and the command /{APP_ID}:open, when you type it, use tokens.</p>
      </section>
      {children}
      <section aria-label="Remove the checklist add-on">
        <h2>Remove the checklist add-on</h2>
        <p className="quiet">If you installed it, it stays in Claude Code even when this app is gone. To remove it, run this in {typeIn}, before you delete the app's data folder:</p>
        <CommandLine command={removeCommand} name="the command for removing" />
        <p className="quiet">If you installed it for one project only, type the first command in the folder of that project, with --scope project or --scope local after it. Your organisation may have installed it, and then only your organisation can remove it.</p>
      </section>
      <About version={version} />
    </div>
  )
}
