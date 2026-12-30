import { useState, type ReactNode } from 'react'

/** Something to use elsewhere, such as a command to type in a terminal, with a button to copy it. `name` tells it from others on the same screen. */
export function CommandLine({ command, name, children }: { command: string; name?: string; children?: ReactNode }) {
  const [copied, setCopied] = useState<boolean>()
  const copy = () => { navigator.clipboard.writeText(command).then(() => setCopied(true), () => setCopied(false)) }
  const word = copied ? 'Copied' : 'Copy'
  return (
    <>
      <div className="command">
        <code>{command}</code>
        <button type="button" className="main" aria-label={name && `${word} ${name}`} onClick={copy}>{word}</button>
        {children}
      </div>
      {copied === false && <p role="status">Select {name ?? 'the command'} to copy it.</p>}
    </>
  )
}
