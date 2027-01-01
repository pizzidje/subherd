import type { SettingsPatch } from '@subherd/engine/browser'
import { useId, useState } from 'react'
import { parseLimit, StopSwitch } from './Settings.js'

const CHOICES = ['2M', '5M', '10M']

/** The question goes away with its answer. Whoever uses the keyboard goes on with what comes after it. */
const moveOn = () => (document.querySelector<HTMLElement>('main [data-run]') ?? document.querySelector<HTMLElement>('.views [aria-current]'))?.focus({ preventScroll: true })

/** Asks once how much one agent may use. Nobody has to answer: it covers nothing, and the settings have the same. `stops` is what the user has chosen there already. */
export function LimitQuestion({ stops, onChange }: { stops: boolean; onChange(patch: SettingsPatch): void }) {
  const [chosen, setChosen] = useState<string>()
  const [typed, setTyped] = useState('')
  const [changed, setChanged] = useState<boolean>()
  const [wrong, setWrong] = useState(false)
  const id = useId(), stop = changed ?? stops
  const answer = (patch: SettingsPatch) => { moveOn(); onChange({ ...patch, limitAsked: true }) }
  const save = () => {
    const tokenLimit = parseLimit(chosen ?? typed)
    if (!tokenLimit) return setWrong(true)
    answer({ tokenLimit, stopAtLimit: stop })
  }
  return (
    <section className="offer" aria-label="Token limit">
      <h2>Warn me when one agent uses more tokens than</h2>
      <div className="limit">
        {CHOICES.map((c) => <button key={c} type="button" aria-pressed={chosen === c} onClick={() => { setChosen(c); setTyped(''); setWrong(false) }}>{c}</button>)}
        <input type="text" aria-label="Another number" autoComplete="off" placeholder="Other" aria-invalid={wrong} aria-describedby={`${id}-hint`} value={typed} onChange={(e) => { setTyped(e.target.value); setChosen(undefined); setWrong(false) }} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
      </div>
      {wrong
        ? <p key="wrong" id={`${id}-hint`} className="wrong" role="alert">Choose one, or type a number such as 200k or 1.5M.</p>
        : <p key="hint" id={`${id}-hint`} className="quiet">For one run of one agent. Tokens read from the cache count too, so a long run can reach millions. You can change this in Settings.</p>}
      <StopSwitch on={stop} onChange={setChanged} />
      <div className="limit">
        <button type="button" className="main" onClick={save}>Save</button>
        <button type="button" onClick={() => answer({})}>No limit</button>
      </div>
    </section>
  )
}
