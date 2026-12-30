import { CommandLine } from './CommandLine.js'

/** Shows the command that installs the checklist add-on, or why that isn't possible now. The app never runs it. */
export function AddonOffer({ command, typeIn, problem, onClose }: { command: string; typeIn: string; problem?: string; onClose?(): void }) {
  const close = onClose && <button type="button" onClick={onClose}>Close</button>
  return (
    <section className="offer" aria-label="Show real percentages">
      <h2>Show real percentages</h2>
      <p>Your agents don't write checklists yet, so their cards show no percentage. A small add-on for Claude Code asks every subagent to write down its steps. It also gives an agent a short note when a call keeps failing. You can switch that off in the settings.</p>
      <p className="quiet">It costs tokens in every project: about 250 more each time a subagent calls Claude, which is about once per tool call. Most are read from the cache. The steps that it writes come on top. With 50 calls that makes about 12,500 to 17,500 tokens. This is calculated, not measured.{problem === undefined && ` To add it, run this in ${typeIn}:`}</p>
      {problem === undefined ? <CommandLine command={command}>{close}</CommandLine> : <><p role="status">{problem}</p>{close}</>}
    </section>
  )
}
