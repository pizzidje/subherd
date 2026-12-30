// Draws the app's icon files from packages/desktop/icons/icon.svg: node scripts/icons.mjs [folder to write into]
// It needs nothing but Node, and runs on all three systems.
// It reads only what that drawing is made of: one rounded square with a rim, and paths of upright rectangles.
// The symbol for VS Code's side bar, packages/vscode/icon.svg, is drawn by hand and not made here.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { deflateSync } from 'node:zlib'

const root = join(import.meta.dirname, '..')
const out = process.argv[2] ?? root
// A comment is no part of the picture.
const svg = readFileSync(join(root, 'packages/desktop/icons/icon.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')

// The drawing

const fail = (what) => { throw new Error(`icon.svg: ${what}`) }

/** All that may stand in the drawing: each element with its attributes, and whether it holds others. What isn't understood would be missing in the icons without a word. */
const KNOWN = {
  svg: { attributes: ['xmlns', 'width', 'height', 'viewBox'], open: true },
  title: { attributes: [], open: true },
  rect: { attributes: ['x', 'y', 'width', 'height', 'rx', 'fill', 'stroke', 'stroke-width'] },
  g: { attributes: ['shape-rendering'], open: true },
  path: { attributes: ['fill', 'd'] },
}
/** The elements of the drawing with their attributes, in their order. Only these are drawn. */
function parse(drawing) {
  const open = [], elements = []
  for (const [part, closed, name, inside, alone, other] of drawing.matchAll(/<(\/)?([\w:-]+)((?:\s+[\w:-]+="[^"<>]*")*)\s*(\/)?>|([^<]+|<)/g)) {
    if (other !== undefined) { if (other.trim() && open.at(-1) !== 'title') fail(`cannot draw ${other.trim().slice(0, 40)}`); continue }
    const known = Object.hasOwn(KNOWN, name) ? KNOWN[name] : fail(`cannot draw <${name}>`)
    if (closed) { if (inside || alone || open.pop() !== name) fail(`cannot read ${part}`); continue }
    if (Boolean(known.open) === Boolean(alone)) fail(`cannot draw <${name}> written like this`)
    // One <svg> holds everything, and a title holds text only.
    if ((name === 'svg') !== (open.length === 0) || (name === 'svg' && elements.length) || open.at(-1) === 'title') fail(`cannot draw <${name}> here`)
    const attributes = {}
    for (const [, attribute, value] of inside.matchAll(/([\w:-]+)="([^"]*)"/g)) {
      if (!known.attributes.includes(attribute) || Object.hasOwn(attributes, attribute)) fail(`cannot draw ${attribute} on <${name}>`)
      attributes[attribute] = value
    }
    // The art is drawn over the tile.
    if (name === 'rect' && elements.some((e) => e.name === 'path')) fail('the tile must come before the art')
    elements.push({ name, ...attributes })
    if (known.open) open.push(name)
  }
  if (open.length) fail(`<${open.at(-1)}> is not closed`)
  return elements
}
const number = (element, attribute) => (/^\d+(\.\d+)?$/.test(element[attribute]) ? Number(element[attribute]) : fail(`${attribute} on <${element.name}> must be a plain number`))
const rgb = (colour) => (/^#[0-9a-f]{6}$/i.test(colour) ? [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)) : fail(`not a colour: ${colour}`))

const elements = parse(svg)
if (elements[0]?.viewBox !== '0 0 1024 1024') fail('the view box must be 1024 units')
const rects = elements.filter((e) => e.name === 'rect')
if (rects.length !== 1) fail('one <rect> is expected')
const [t] = rects
const tile = { x: number(t, 'x'), size: number(t, 'width'), radius: number(t, 'rx'), rim: number(t, 'stroke-width'), fill: rgb(t.fill), stroke: rgb(t.stroke) }
if (number(t, 'y') !== tile.x || number(t, 'height') !== tile.size || 2 * tile.x + tile.size !== 1024) fail('the tile must be square and in the middle')
if (tile.rim / 2 > tile.x || tile.radius > tile.size / 2) fail('the tile must fit into the picture, and its corners into the tile')

/** Every rectangle of the art, in the drawing's units. */
const art = elements.filter((e) => e.name === 'path').flatMap(({ fill, d = fail('a path without d') }) => {
  // The way back is as long as the way there, or it would be no rectangle.
  const shape = /M(\d+) (\d+)h(\d+)v(\d+)h-\3z/g
  if (d.replace(shape, '') !== '') fail('a path may hold rectangles only')
  return [...d.matchAll(shape)].map((found) => {
    const [x, y, w, h] = found.slice(1).map(Number)
    if (x + w > 1024 || y + h > 1024) fail('a shape leaves the picture')
    return { x, y, w, h, colour: rgb(fill) }
  })
})

// Pixels

/** The art is drawn on cells of 64 units, from 192: whole pixels at 16, 32, 48, 64 and up. */
const CELL = 64, FROM = 192
/**
 * At 24 pixels a cell would be one and a half pixels and blur. There it is 2 pixels, from the 3rd,
 * and the tile grows with it: from 1 to 23.
 */
function layout(size) {
  const units = size / 1024
  const edge = tile.x - tile.rim / 2 // the outside of the rim
  if (size === 24) return { art: { scale: 2 / CELL, from: 2 }, tile: { scale: 22 / (1024 - 2 * edge), from: 1 - edge * (22 / (1024 - 2 * edge)) } }
  return { art: { scale: units, from: FROM * units }, tile: { scale: units, from: 0 } }
}

/** How much of the pixel at x, y lies inside a rounded square, from 0 to 1. */
function covered(x, y, { from, to, radius }) {
  const inner = (to - from) / 2 - radius, middle = (from + to) / 2
  const distance = (px, py) => {
    const dx = Math.abs(px - middle) - inner, dy = Math.abs(py - middle) - inner
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius
  }
  const d = distance(x + 0.5, y + 0.5)
  if (d <= -0.75) return 1
  if (d >= 0.75) return 0
  const STEPS = 16
  let inside = 0
  for (let j = 0; j < STEPS; j++) for (let i = 0; i < STEPS; i++) if (distance(x + (i + 0.5) / STEPS, y + (j + 0.5) / STEPS) <= 0) inside++
  return inside / (STEPS * STEPS)
}

/** RGBA, top line first, not multiplied by alpha. */
function draw(size) {
  const at = layout(size), pixels = Buffer.alloc(size * size * 4)
  const square = (grow) => ({
    from: at.tile.from + (tile.x - grow) * at.tile.scale,
    to: at.tile.from + (tile.x + tile.size + grow) * at.tile.scale,
    radius: (tile.radius + grow) * at.tile.scale,
  })
  const outside = square(tile.rim / 2), inside = square(-tile.rim / 2)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const all = covered(x, y, outside)
    if (all === 0) continue
    const fill = covered(x, y, inside)
    pixels.set([...tile.fill.map((c, i) => Math.round((c * fill + tile.stroke[i] * (all - fill)) / all)), Math.round(all * 255)], (y * size + x) * 4)
  }
  const place = (unit) => {
    const pixel = at.art.from + (unit - FROM) * at.art.scale
    return Number.isInteger(pixel) && pixel >= 0 && pixel <= size ? pixel : fail(`the art is not on whole pixels of the picture at ${size}`)
  }
  for (const r of art) {
    for (let y = place(r.y); y < place(r.y + r.h); y++) for (let x = place(r.x); x < place(r.x + r.w); x++) pixels.set([...r.colour, 255], (y * size + x) * 4)
  }
  return pixels
}

// File formats

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc = (bytes) => (bytes.reduce((c, byte) => CRC[(c ^ byte) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }

/** Nothing but the picture: no text, time or colour profile. */
function png(size) {
  const pixels = draw(size), width = size * 4
  const chunk = (name, data) => { const body = Buffer.concat([Buffer.from(name, 'latin1'), data]); return Buffer.concat([u32(data.length), body, u32(crc(body))]) }
  const lines = Buffer.concat(Array.from({ length: size }, (_, y) => Buffer.concat([Buffer.from([0]), pixels.subarray(y * width, (y + 1) * width)])))
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', deflateSync(lines, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** The form of the small pictures in an .ico that every Windows tool reads: a bitmap, bottom line first, and a mask. */
function bitmap(size) {
  const pixels = draw(size), maskLine = Math.ceil(size / 32) * 4
  const head = Buffer.alloc(40), colours = Buffer.alloc(size * size * 4), mask = Buffer.alloc(size * maskLine)
  head.writeUInt32LE(40, 0); head.writeInt32LE(size, 4); head.writeInt32LE(size * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = (y * size + x) * 4, line = size - 1 - y
    colours.set([pixels[from + 2], pixels[from + 1], pixels[from], pixels[from + 3]], (line * size + x) * 4)
    if (pixels[from + 3] === 0) mask[line * maskLine + (x >> 3)] |= 128 >> (x & 7)
  }
  return Buffer.concat([head, colours, mask])
}

function ico(sizes) {
  const pictures = sizes.map((size) => ({ size, data: size < 256 ? bitmap(size) : png(size) }))
  const head = Buffer.alloc(6 + 16 * pictures.length)
  head.writeUInt16LE(1, 2); head.writeUInt16LE(pictures.length, 4)
  let at = head.length
  pictures.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i
    head[entry] = size % 256; head[entry + 1] = size % 256 // 0 stands for 256
    head.writeUInt16LE(1, entry + 4); head.writeUInt16LE(32, entry + 6); head.writeUInt32LE(data.length, entry + 8); head.writeUInt32LE(at, entry + 12)
    at += data.length
  })
  return Buffer.concat([head, ...pictures.map((p) => p.data)])
}

/** The .icns run-length packing: below 128, that many bytes and one more follow as they are; above, the next byte 3 to 130 times. */
function pack(bytes) {
  const packed = []
  let plain = []
  const flush = () => { if (plain.length) packed.push(plain.length - 1, ...plain); plain = [] }
  for (let at = 0; at < bytes.length;) {
    let run = 1
    while (run < 130 && bytes[at + run] === bytes[at]) run++
    if (run >= 3) { flush(); packed.push(run + 125, bytes[at]); at += run }
    else { plain.push(bytes[at++]); if (plain.length === 128) flush() }
  }
  flush()
  return packed
}
/** At 16 and 32 pixels Apple's own iconutil stores four packed planes, not a PNG. */
function argb(size) {
  const pixels = draw(size)
  const plane = (channel) => pack(Array.from({ length: size * size }, (_, i) => pixels[i * 4 + channel]))
  return Buffer.concat([Buffer.from('ARGB'), Buffer.from([3, 0, 1, 2].flatMap(plane))])
}

/** Apple's type codes: 16 to 512 points, each also @2x. */
const ICNS = [['ic04', 16], ['ic11', 32], ['ic05', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]]
function icns() {
  const block = (type, data) => Buffer.concat([Buffer.from(type, 'latin1'), u32(data.length + 8), data])
  return block('icns', Buffer.concat(ICNS.map(([type, size]) => block(type, size === 16 || type === 'ic05' ? argb(size) : png(size)))))
}

// The files

for (const [path, data] of [
  ['packages/desktop/icons/icon.icns', icns()],
  ['packages/desktop/icons/icon.ico', ico([16, 24, 32, 48, 64, 128, 256])],
  ['packages/desktop/icons/icon.png', png(1024)],
  ['packages/vscode/icon.png', png(256)],
]) {
  mkdirSync(dirname(join(out, path)), { recursive: true })
  writeFileSync(join(out, path), data)
}
