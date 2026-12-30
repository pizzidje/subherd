import { PassThrough, Writable } from 'node:stream'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import xterm from '@xterm/headless'

/** A made-up terminal window: keys go in, and an emulator shows what comes out. */
export class FakeTerminal {
  /** Everything the app wrote, one entry per write. */
  readonly written: string[] = []
  readonly raw: boolean[] = []
  readonly stdin: NodeJS.ReadStream
  readonly stdout: NodeJS.WriteStream
  private readonly screen: InstanceType<typeof xterm.Terminal>

  constructor(columns = 120, rows = 40) {
    this.screen = new xterm.Terminal({ cols: columns, rows, allowProposedApi: true, scrollback: 0 })
    this.screen.loadAddon(new Unicode11Addon()); this.screen.unicode.activeVersion = '11'
    this.stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: (on: boolean) => { this.raw.push(on) } }) as unknown as NodeJS.ReadStream
    const { written, screen } = this
    this.stdout = Object.assign(new Writable({ write(chunk: Buffer, _encoding, done) { written.push(chunk.toString()); screen.write(chunk); done() } }), { isTTY: true, columns, rows, getColorDepth: () => 24 }) as unknown as NodeJS.WriteStream
  }

  press(keys: string) { this.stdin.push(keys) }
  /** A left click on the first place that shows this text, or on the sign that many columns after it. */
  click(text: string, after = 0) {
    const y = this.lines.findIndex((l) => l.includes(text))
    if (y < 0) throw new Error(`"${text}" is not on the screen`)
    this.clickAt(this.lines[y]!.indexOf(text) + after, y)
  }
  clickAt(x: number, y: number) { for (const end of 'Mm') this.press(`\x1b[<0;${x + 1};${y + 1}${end}`) }
  resize(columns: number, rows: number) { this.screen.resize(columns, rows); Object.assign(this.stdout, { columns, rows }); this.stdout.emit('resize') }
  get lines(): string[] { return Array.from({ length: this.screen.rows }, (_, y) => this.screen.buffer.active.getLine(y)!.translateToString(true, 0, this.screen.cols)) }
  get text(): string { return this.lines.join('\n') }
  signAt(x: number, y: number): string { return this.screen.buffer.active.getLine(y)!.getCell(x)!.getChars() || ' ' }
  get output(): string { return this.written.join('') }
  /** Whether the app's own screen is shown, and not what was there before. */
  get onSecondScreen(): boolean { return this.screen.buffer.active.type === 'alternate' }
  /** Whether clicks are sent to the app. */
  get reportsClicks(): boolean { return this.screen.modes.mouseTrackingMode !== 'none' }
}
