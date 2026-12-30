/** Ask the terminal to report clicks and the wheel, with numbers as text. */
export const MOUSE_ON = '\x1b[?1000h\x1b[?1006h', MOUSE_OFF = '\x1b[?1006l\x1b[?1000l'

/** Something done with the mouse, and the cell it was done on, counted from 0. The wheel goes up or down. */
export interface Mouse { does: 'click' | 'release' | 'up' | 'down'; x: number; y: number }

const START = '\x1b[<'
/** How terminals that don't know the newer form start a report. Three signs follow, which can look like any key. */
export const OLD_START = '\x1b[M'
/** No real report is longer. */
const LONGEST = 30
/** With Shift, Ctrl or Alt, or while the mouse moves, the number is another one. */
const MEANING: Record<string, Mouse['does']> = { '0M': 'click', '0m': 'release', '64M': 'up', '65M': 'down' }

function meaningOf(report: string): Mouse | undefined {
  const [, button, x, y, end] = /^(\d+);(\d+);(\d+)([Mm])$/.exec(report) ?? []
  const does = button === undefined ? undefined : MEANING[`${button}${end}`]
  return does && { does, x: Number(x) - 1, y: Number(y) - 1 }
}

/**
 * Node doesn't know mouse reports: it passes on their start as a key without a name, and then each sign as a key of its own.
 * What this makes is given every key in turn, and tells which are part of a report and what a whole one says.
 * Whatever can't be part of one ends it and is a key again. Only the older form can hold keys back, because any letter can be part of it:
 * when its three signs don't come soon, whoever reads has to start with a new reader.
 */
export function reportReader(): (sequence: string) => Mouse | 'part' | undefined {
  /** What came of a report after its start. */
  let report: string | undefined
  let oldSigns = 0
  return (sequence) => {
    if (sequence === START) { report = ''; oldSigns = 0; return 'part' }
    if (sequence === OLD_START) { report = undefined; oldSigns = 3; return 'part' }
    if (oldSigns > 0) {
      oldSigns = sequence.length === 1 && sequence >= ' ' ? oldSigns - 1 : -1
      if (oldSigns >= 0) return 'part'
    }
    if (report === undefined) return undefined
    const before = report
    report = undefined
    if (/^[Mm]$/.test(sequence)) return meaningOf(before + sequence) ?? 'part'
    if (!/^[\d;]$/.test(sequence) || before.length >= LONGEST) return undefined
    report = before + sequence
    return 'part'
  }
}
