/**
 * What to write to show these lines instead of whatever was there. Each line is cleared before its text:
 * after a full line the cursor still stands on the last column, and clearing would take the last letter with it.
 */
export function redraw(lines: string[]): string {
  const last = lines.length - 1
  return `\x1b[H${lines.map((line, i) => `${i < last ? '\x1b[K' : '\x1b[J'}${line}`).join('\r\n') || '\x1b[J'}`
}

/** What to write to turn one picture into the next, when both have the same size. Empty when they are the same. */
export function changes(before: string[], lines: string[]): string {
  return lines.map((line, i) => (line === before[i] ? '' : `\x1b[${i + 1};1H\x1b[K${line}`)).join('')
}
