/** One word for `sh`, whatever is in it. */
export const forSh = (text: string) => `'${text.replaceAll("'", "'\\''")}'`
/** For a script of `cmd`, where a single percent sign starts a variable. */
export const escapePercent = (text: string) => text.replaceAll('%', '%%')

/**
 * A text for a line that starts PowerShell and has it all in double quotes. No way to quote a path works in both PowerShell and `cmd`,
 * but such a line does. Signs that would mean something there, or to `cmd`, stand as their numbers: dollars, backticks, percent
 * signs, and the curly quotes, which PowerShell takes for straight ones.
 */
export function forPowerShell(text: string): string {
  const parts = text.split(/([$`%\u2018-\u201B\u201C-\u201E])/).map((part, i) => (i % 2 ? `[char]${part.charCodeAt(0)}` : part && `'${part.replaceAll("'", "''")}'`))
  return parts.filter(Boolean).join('+')
}

/** Keeps the window open until the reason has been read. Without a terminal nobody could press anything. */
export const WAIT = "if [ -t 0 ]; then echo 'Press Enter to close.'; read -r _; fi"

/**
 * A program of Windows by its full path. By its name alone Windows and `cmd` would first look for it in the current folder, which can be
 * a project of somebody else. Nothing in this path needs quotes: a folder with an odd name isn't Windows' own.
 */
export function ofWindows(program: string): string {
  const root = process.env.SystemRoot ?? ''
  return [/^[a-z]:(?:\\[\w.-]+)+$/i.test(root) ? root : 'C:\\Windows', 'System32', program].join('\\')
}
