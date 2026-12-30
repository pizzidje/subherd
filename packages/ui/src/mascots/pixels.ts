/** One mascot picture. The creature stands on the bottom row; the space above is for hats, sleep marks and juggling. */
export const WIDTH = 52
export const HEIGHT = 34

export class Pixels {
  private readonly cells = new Array<string | undefined>(WIDTH * HEIGHT)

  set(x: number, y: number, colour: string | undefined): void {
    x = Math.round(x)
    y = Math.round(y)
    if (colour && x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT) this.cells[y * WIDTH + x] = colour
  }

  rect(x: number, y: number, width: number, height: number, colour: string): void {
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) this.set(x + i, y + j, colour)
  }

  line(x1: number, y1: number, x2: number, y2: number, colour: string, thick = 1): void {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1)
    for (let i = 0; i <= steps; i++) this.rect(Math.round(x1 + ((x2 - x1) * i) / steps), Math.round(y1 + ((y2 - y1) * i) / steps), thick, thick, colour)
  }

  /** Rows of letters, each letter a colour in `palette`. Other characters are see-through. */
  sprite(rows: string[], x: number, y: number, palette: Record<string, string>): void {
    rows.forEach((row, j) => [...row].forEach((letter, i) => this.set(x + i, y + j, palette[letter])))
  }

  forEach(draw: (x: number, y: number, colour: string) => void): void {
    this.cells.forEach((colour, i) => { if (colour) draw(i % WIDTH, Math.floor(i / WIDTH), colour) })
  }

  colours(): Set<string> { return new Set(this.cells.filter((c) => c !== undefined)) }
  count(): number { return this.cells.filter(Boolean).length }
  key(): string { return Array.from(this.cells, (c) => c ?? '').join() }
}
