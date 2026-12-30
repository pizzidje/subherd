/** How many colours the terminal has, in bits, as given by `stdout.getColorDepth()`. */
export type Depth = 1 | 4 | 8 | 24
type Rgb = readonly [r: number, g: number, b: number]
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb

const STEPS = [0, 95, 135, 175, 215, 255]
/** The 256 colours without the first 16, which every theme changes: a cube of 6 x 6 x 6, then 24 greys. */
const OF_256: Rgb[] = [
  ...STEPS.flatMap((r) => STEPS.flatMap((g) => STEPS.map((b): Rgb => [r, g, b]))),
  ...Array.from({ length: 24 }, (_, i): Rgb => [8 + i * 10, 8 + i * 10, 8 + i * 10]),
]
/** The 16 colours as VS Code shows them. Other terminals come close. */
const OF_16: Rgb[] = [
  [0, 0, 0], [205, 49, 49], [13, 188, 121], [229, 229, 16], [36, 114, 200], [188, 63, 188], [17, 168, 205], [229, 229, 229],
  [102, 102, 102], [241, 76, 76], [35, 209, 139], [245, 245, 67], [59, 142, 234], [214, 112, 214], [41, 184, 219], [255, 255, 255],
]

/** A colour as people see it: equal distances look equally different. By the numbers alone a bluish grey would turn violet and dark yellow orange. */
function seen(rgb: Rgb): Rgb {
  const [r, g, b] = rgb.map((v) => (v > 10 ? ((v / 255 + 0.055) / 1.055) ** 2.4 : v / 255 / 12.92)) as unknown as Rgb
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** A search that remembers what it found: only a few colours are used, again and again. */
function finder(colours: Rgb[], found = new Map<string, number>()): (hex: string) => number {
  const list = colours.map(seen)
  return (hex) => {
    let best = found.get(hex)
    if (best === undefined) {
      const [l, a, b] = seen(rgbOf(hex))
      const far = list.map((c) => Math.hypot(c[0] - l, c[1] - a, c[2] - b))
      found.set(hex, best = far.indexOf(Math.min(...far)))
    }
    return best
  }
}
// The purple body and its shade have the same nearest colour, 98. The shade keeps it and the body gets the second nearest, 141.
const nearestOf256 = finder(OF_256, new Map([['#9B6CF0', 141 - 16]])), nearestOf16 = finder(OF_16)

/** The numbers of a colour command, for a colour written as #RRGGBB. Empty when the terminal has no colours. */
export function sgr(hex: string, where: 'fg' | 'bg', depth: Depth): string {
  if (depth === 1) return ''
  const back = where === 'bg' ? 10 : 0
  if (depth === 24) return `${38 + back};2;${rgbOf(hex).join(';')}`
  if (depth === 8) return `${38 + back};5;${16 + nearestOf256(hex)}`
  const n = nearestOf16(hex)
  return String((n < 8 ? 30 + n : 82 + n) + back)
}
