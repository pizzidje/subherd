import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { afterAll, beforeAll, expect, test } from 'vitest'

// The icon files are read from their bytes: no browser and no tool of one system.
const root = join(import.meta.dirname, '../../..')
const ICNS = 'packages/desktop/icons/icon.icns', ICO = 'packages/desktop/icons/icon.ico', PNG = 'packages/desktop/icons/icon.png'
const SOURCE = 'packages/desktop/icons/icon.svg', VS_PNG = 'packages/vscode/icon.png', VS_SVG = 'packages/vscode/icon.svg'
const MADE = [ICNS, ICO, PNG, VS_PNG]
const DESIGN = ['#0B0B0D', '#1C1C1E', '#38383A', '#8E8E93', '#F2F2F7', '#FFD21F']
const file = (path: string, from = root) => readFileSync(join(from, path))

interface Picture { size: number; rgba: Buffer }
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
/** Square, 8 bits, RGBA, and nothing but the picture: a text or time chunk could name the computer. */
function png(bytes: Buffer): Picture {
  expect(bytes.subarray(0, 8)).toEqual(SIGNATURE)
  const chunks: [string, Buffer][] = []
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) chunks.push([bytes.toString('latin1', at + 4, at + 8), bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at))])
  expect(chunks.map(([name]) => name)).toEqual(['IHDR', 'IDAT', 'IEND'])
  const head = chunks[0]![1], size = head.readUInt32BE(0)
  expect([head.readUInt32BE(4), ...head.subarray(8)]).toEqual([size, 8, 6, 0, 0, 0])
  const lines = inflateSync(chunks[1]![1]), width = size * 4
  expect(lines.length).toBe(size * (width + 1))
  return { size, rgba: Buffer.concat(Array.from({ length: size }, (_, y) => { expect(lines[y * (width + 1)]).toBe(0); return lines.subarray(y * (width + 1) + 1, (y + 1) * (width + 1)) })) }
}

/** The small pictures of an .ico: a bitmap without its file header, bottom line first, BGRA, then a 1-bit mask. */
function bitmap(bytes: Buffer): Picture {
  const size = bytes.readUInt32LE(4), maskLine = Math.ceil(size / 32) * 4
  expect([bytes.readUInt32LE(0), bytes.readInt32LE(8), bytes.readUInt16LE(12), bytes.readUInt16LE(14), bytes.readUInt32LE(16)]).toEqual([40, size * 2, 1, 32, 0])
  expect(bytes.length).toBe(40 + size * size * 4 + size * maskLine)
  const rgba = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = 40 + ((size - 1 - y) * size + x) * 4
    rgba.set([bytes[from + 2]!, bytes[from + 1]!, bytes[from]!, bytes[from + 3]!], (y * size + x) * 4)
  }
  return { size, rgba }
}

function ico(bytes: Buffer): Picture[] {
  expect([bytes.readUInt16LE(0), bytes.readUInt16LE(2)]).toEqual([0, 1])
  let end = 6 + 16 * bytes.readUInt16LE(4)
  const pictures = Array.from({ length: bytes.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + 16 * i, length = bytes.readUInt32LE(entry + 8), at = bytes.readUInt32LE(entry + 12)
    expect([at, bytes.readUInt16LE(entry + 4), bytes.readUInt16LE(entry + 6)]).toEqual([end, 1, 32]); end += length
    const data = bytes.subarray(at, at + length), picture = data.subarray(0, 8).equals(SIGNATURE) ? png(data) : bitmap(data)
    expect([bytes[entry], bytes[entry + 1]]).toEqual([picture.size % 256, picture.size % 256])
    return picture
  })
  expect(bytes.length).toBe(end)
  return pictures
}

/** The 16 and 32 pixel pictures of an .icns are not PNGs: four planes, A R G B, each run-length packed. */
function argb(bytes: Buffer, size: number): Picture {
  expect(bytes.toString('latin1', 0, 4)).toBe('ARGB')
  const values: number[] = []
  let at = 4
  while (at < bytes.length) {
    const n = bytes[at++]!
    if (n < 128) { values.push(...bytes.subarray(at, at + n + 1)); at += n + 1 } else values.push(...Array<number>(n - 125).fill(bytes[at++]!))
  }
  const count = size * size
  expect(values.length).toBe(count * 4)
  return { size, rgba: Buffer.from(Array.from({ length: count * 4 }, (_, i) => values[(((i % 4) + 1) % 4) * count + (i >> 2)]!)) }
}

/** Type code to pixels: what macOS takes for 16 to 512 points, each also @2x. */
const TYPES: Record<string, number> = { ic04: 16, ic05: 32, ic11: 32, ic12: 64, ic07: 128, ic13: 256, ic08: 256, ic14: 512, ic09: 512, ic10: 1024 }
function icns(bytes: Buffer): Record<string, Picture> {
  expect([bytes.toString('latin1', 0, 4), bytes.readUInt32BE(4)]).toEqual(['icns', bytes.length])
  const pictures: Record<string, Picture> = {}
  for (let at = 8; at < bytes.length; at += bytes.readUInt32BE(at + 4)) {
    const type = bytes.toString('latin1', at, at + 4), data = bytes.subarray(at + 8, at + bytes.readUInt32BE(at + 4))
    expect(Object.keys(TYPES)).toContain(type)
    pictures[type] = type === 'ic04' || type === 'ic05' ? argb(data, TYPES[type]!) : png(data)
  }
  return pictures
}

const pixel = ({ size, rgba }: Picture, x: number, y: number) => rgba.toString('hex', (y * size + x) * 4, (y * size + x) * 4 + 4)
const every = () => [png(file(PNG)), png(file(VS_PNG)), ...ico(file(ICO)), ...Object.values(icns(file(ICNS)))]

test('icon.png is 1024 pixels and the picture for VS Code 256', () => {
  expect(png(file(PNG)).size).toBe(1024); expect(png(file(VS_PNG)).size).toBe(256)
})
test('icon.ico has the sizes Windows asks for', () => {
  expect(ico(file(ICO)).map((p) => p.size)).toEqual([16, 24, 32, 48, 64, 128, 256])
})
test('icon.icns has every size from 16 to 1024, with the @2x ones', () => {
  const found = icns(file(ICNS))
  expect(Object.fromEntries(Object.entries(found).map(([type, p]) => [type, p.size]))).toEqual(TYPES)
})
test('every picture has clear corners and is solid in the middle', () => {
  for (const p of every()) {
    const last = p.size - 1
    for (const [x, y] of [[0, 0], [last, 0], [0, last], [last, last]] as const) expect(pixel(p, x, y).slice(6), `corner of ${p.size}`).toBe('00')
    expect(pixel(p, p.size >> 1, p.size >> 1).slice(6), `middle of ${p.size}`).toBe('ff')
  }
})
/** Points of the drawing, and what is there. The eyes light up. */
const PLACES: [string, number, number, string][] = [
  ['left eye', 352, 544, '#FFD21F'], ['right eye', 672, 544, '#FFD21F'], ['mask', 288, 288, '#0B0B0D'], ['muzzle', 288, 416, '#F2F2F7'],
  ['fur', 320, 224, '#8E8E93'], ['tile', 224, 224, '#1C1C1E'], ['rim', 512, 106, '#38383A'],
]
test('both PNG icons show the drawing: the same colour at the same places', () => {
  for (const path of [PNG, VS_PNG]) {
    const p = png(file(path)), at = (unit: number) => Math.floor(unit * p.size / 1024)
    for (const [what, x, y, colour] of PLACES) expect(pixel(p, at(x), at(y)), `${what} in ${path}`).toBe(`${colour.slice(1).toLowerCase()}ff`)
    expect(pixel(p, 0, 0), path).toMatch(/00$/)
  }
})
test('in the PNG icons every solid pixel has a colour of the design, but for the smooth inner edge of the rim', () => {
  const [fill, stroke] = [[0x1c, 0x1c, 0x1e], [0x38, 0x38, 0x3a]] as const
  const design = DESIGN.map((c) => c.slice(1).toLowerCase())
  for (const path of [PNG, VS_PNG]) {
    const p = png(file(path)), units = 1024 / p.size
    let mixed = 0
    for (let y = 0; y < p.size; y++) for (let x = 0; x < p.size; x++) {
      const [r, g, b, a] = p.rgba.subarray((y * p.size + x) * 4, (y * p.size + x) * 4 + 4) as unknown as [number, number, number, number]
      if (a !== 255 || design.includes(pixel(p, x, y).slice(0, 6))) continue
      // How far the middle of the pixel is from the inner edge of the rim, a rounded square from 112 to 912 with a corner of 173.
      const dx = Math.abs((x + 0.5) * units - 512) - 227, dy = Math.abs((y + 0.5) * units - 512) - 227
      const far = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - 173
      expect(Math.abs(far), `${path} at ${x},${y}`).toBeLessThanOrEqual(1.5 * units)
      ;[r, g, b].forEach((c, i) => { expect(c).toBeGreaterThanOrEqual(fill[i]!); expect(c).toBeLessThanOrEqual(stroke[i]!) })
      mixed++
    }
    expect(mixed, path).toBeLessThan(p.size * 8)
  }
})

test('at 16, 24 and 32 pixels each cell of the face is a whole block of one colour', () => {
  const big = png(file(PNG)) // the art: 10 cells of 64 from 192
  const small = [...ico(file(ICO)), ...Object.values(icns(file(ICNS)))].filter((p) => p.size <= 32)
  expect(small.map((p) => p.size).sort()).toEqual([16, 16, 24, 32, 32, 32])
  for (const p of small) {
    const [cell, from] = ({ 16: [1, 3], 24: [2, 2], 32: [2, 6] } as Record<number, [number, number]>)[p.size]!
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
      const want = pixel(big, 224 + x * 64, 224 + y * 64)
      // The four corner cells hold no art, and the round corner of the tile runs through them at 24.
      if ((x === 0 || x === 9) && (y === 0 || y === 9)) { expect(want).toBe('1c1c1eff'); continue }
      for (let i = 0; i < cell; i++) for (let j = 0; j < cell; j++) expect(pixel(p, from + x * cell + i, from + y * cell + j), `${p.size}: cell ${x},${y}`).toBe(want)
    }
  }
})

test('icon.svg is flat shapes in the colours of the design', () => {
  const svg = file(SOURCE).toString('utf8')
  expect(svg).not.toMatch(/gradient|filter|<text[\s>]|<image|<script|<style|href|url\(|opacity/i)
  expect([...new Set(svg.match(/#[0-9a-f]{3,8}\b/gi))].sort()).toEqual(DESIGN)
  expect([...svg.matchAll(/(?:fill|stroke)="([^"]*)"/g)].every(([, value]) => DESIGN.includes(value!))).toBe(true)
})
test('the symbol for the side bar of VS Code has one colour, the one VS Code gives it', () => {
  const svg = file(VS_SVG).toString('utf8')
  expect(svg).toContain('width="24" height="24" viewBox="0 0 24 24"')
  expect([...svg.matchAll(/(?:fill|stroke|color)="([^"]*)"/g)].map(([, value]) => value)).toEqual(['currentColor'])
  expect(svg).not.toMatch(/#[0-9a-f]{3}|rgb|style=|gradient|filter|<text|<image|<script|href|opacity/i)
})
test('no file says where or by whom it was made', () => {
  // The pictures hold nothing but pixels: png() allows no other chunk, icns() and ico() no other entry.
  every()
  for (const path of [...MADE, SOURCE, VS_SVG]) expect(file(path).toString('latin1'), path).not.toMatch(/[\\/]Users[\\/]|\/home\/|file:|[A-Z]:\\/)
})

let first: string, second: string
beforeAll(() => {
  const make = () => { const out = mkdtempSync(join(tmpdir(), 'icons-')); execFileSync(process.execPath, [join(root, 'scripts/icons.mjs'), out]); return out }
  first = make(); second = make()
}, 60_000)
afterAll(() => { for (const out of [first, second]) rmSync(out, { recursive: true, force: true }) })

test('the script gives the same bytes when run again', () => {
  for (const path of MADE) expect(file(path, first).equals(file(path, second)), path).toBe(true)
})
test('the committed files show what the script makes from icon.svg now', () => {
  // Pixels and not bytes: another version of Node may pack the same picture differently.
  const pictures = (from: string) => [png(file(PNG, from)), png(file(VS_PNG, from)), ...ico(file(ICO, from)), ...Object.values(icns(file(ICNS, from)))]
  const made = pictures(first)
  pictures(root).forEach((p, i) => expect(p.rgba.equals(made[i]!.rgba), `picture ${i}, ${p.size} pixels`).toBe(true))
})

/** Runs a copy of the script on a changed copy of the drawing, and says what it complained about, or gives the picture for VS Code that it made. */
function run(change: (svg: string) => string): { refused: string; made?: Buffer } {
  const dir = mkdtempSync(join(tmpdir(), 'icons-bad-'))
  try {
    mkdirSync(join(dir, 'scripts')); mkdirSync(join(dir, 'packages/desktop/icons'), { recursive: true })
    cpSync(join(root, 'scripts/icons.mjs'), join(dir, 'scripts/icons.mjs'))
    const drawing = file(SOURCE).toString('utf8'), changed = change(drawing)
    expect(changed, 'the change did nothing').not.toBe(drawing)
    writeFileSync(join(dir, SOURCE), changed)
    try { execFileSync(process.execPath, [join(dir, 'scripts/icons.mjs'), join(dir, 'out')], { stdio: 'pipe' }); return { refused: '', made: file(VS_PNG, join(dir, 'out')) } } catch (error) { return { refused: String((error as { stderr: Buffer }).stderr).match(/Error: (icon\.svg: .*)/)?.[1] ?? 'failed otherwise' } }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
const refusal = (change: (svg: string) => string) => run(change).refused
test('a path written over several lines is drawn like the others', () => {
  const { refused, made } = run((svg) => svg.replaceAll('<path ', '<path\n      '))
  expect(refused).toBe(''); expect(png(made!).rgba.equals(png(file(VS_PNG)).rgba)).toBe(true)
})
const inGroup = (part: string) => (svg: string) => svg.replace('</g>', `${part}</g>`)
test.each<[string, (svg: string) => string]>([
  ['a circle', inGroup('<circle cx="1" cy="1" r="1" />')],
  ['a path that is closed with a tag', inGroup('<path fill="#FFD21F" d="M256 192h64v64h-64z"></path>')],
  ['a turned group', (svg) => svg.replace('<g ', '<g transform="rotate(45)" ')],
  ['a colour on the group', (svg) => svg.replace('<g ', '<g fill="#FFD21F" ')],
  ['a see-through path', (svg) => svg.replace('<path ', '<path opacity="0.5" ')],
  ['an attribute in single quotes', (svg) => svg.replace('<path ', "<path opacity='0.5' ")],
  ['a second rectangle', inGroup('<rect x="1" y="1" width="1" height="1" />')],
  ['an outline on the drawing', (svg) => svg.replace('<svg ', '<svg stroke="#FFD21F" ')],
  ['loose text', inGroup('hello')],
  ['a path under the tile', (svg) => svg.replace('<rect ', '<path fill="#FFD21F" d="M256 192h64v64h-64z" /><rect ')],
  ['a shape whose way back is another length', inGroup('<path fill="#FFD21F" d="M256 192h64v64h-128z" />')],
  ['a curve', inGroup('<path fill="#FFD21F" d="M256 192c1 1 2 2 3 3z" />')],
  ['a tile without a corner', (svg) => svg.replace(' rx="179"', '')],
  ['a tile without a width of its rim', (svg) => svg.replace(' stroke-width="12"', '')],
  ['a number with a unit', (svg) => svg.replace('stroke-width="12"', 'stroke-width="12px"')],
  ['a number in percent', (svg) => svg.replace('rx="179"', 'rx="10%"')],
  ['a corner larger than the tile', (svg) => svg.replace('rx="179"', 'rx="900"')],
  ['a tile that is not in the middle', (svg) => svg.replace('x="106" y="106"', 'x="100" y="100"')],
  ['a tile whose rim leaves the picture', (svg) => svg.replace('x="106" y="106" width="812" height="812"', 'x="0" y="0" width="1024" height="1024"')],
  ['a shape past the right edge', inGroup('<path fill="#FFD21F" d="M1024 192h64v64h-64z" />')],
  ['a shape that no small size has room for', inGroup('<path fill="#FFD21F" d="M0 0h64v64h-64z" />')],
  ['a drawing inside the drawing', inGroup('<svg viewBox="0 0 1024 1024"></svg>')],
  ['a shape after the end', (svg) => `${svg}<path fill="#FFD21F" d="M256 192h64v64h-64z" />`],
  ['another view box, with the right one only in the title', (svg) => svg.replace('viewBox="0 0 1024 1024"', 'viewBox="0 0 512 512"').replace('<title>', '<title>viewBox="0 0 1024 1024" ')],
  ['a shape in the title', (svg) => svg.replace('</title>', '<path fill="#FFD21F" d="M256 192h64v64h-64z" /></title>')],
  ['an attribute twice', (svg) => svg.replace('rx="179"', 'rx="179" rx="0"')],
])('the script refuses %s instead of leaving it out', (_, change) => { expect(refusal(change)).toMatch(/^icon\.svg: /) })
test('a comment is no part of the picture, also with a shape in it', () => {
  expect(refusal((svg) => svg.replace('</g>', '<!-- <circle /> <path fill="#FFD21F" d="M0 0h64v64h-64z" /> --></g>'))).toBe('')
})
