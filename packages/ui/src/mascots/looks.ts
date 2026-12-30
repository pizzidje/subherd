import type { MascotChoice, Status } from '@subherd/engine/browser'
import { ACTIVITIES, type ActivityName } from './activities.js'
import { BODIES, type BodyName } from './bodies.js'

/** Body, light and dark shade. None may come near the terracotta of Claude; a test checks this. */
export const COLOURS = {
  blue: ['#3E8BFF', '#A9CCFF', '#2460C4'],
  green: ['#3CC45E', '#B4EDBF', '#23833C'],
  red: ['#F2364B', '#FFB3C1', '#A51C33'],
  yellow: ['#FFD21F', '#FFF1A8', '#C79A00'],
  steel: ['#8D9BAE', '#C9D2DE', '#5C687A'],
  pink: ['#FF7AB8', '#FFD0E6', '#C4458A'],
  purple: ['#9B6CF0', '#D8C6FF', '#6741B4'],
  teal: ['#22BDB4', '#A6EFE9', '#137F7A'],
  white: ['#EEF1F6', '#FFFFFF', '#AEB6C4'],
  lime: ['#B4DB2E', '#E6F7A3', '#7C9A14'],
} as const satisfies Record<string, readonly [string, string, string]>
export type ColourName = keyof typeof COLOURS

export const DARK = '#1B2030', WHITE = '#FFFFFF'
/** The colour of each letter in a drawing of a body. */
export function paletteOf(colour: ColourName): Record<string, string> {
  const [b, l, d] = COLOURS[colour]
  return { b, l, d, w: colour === 'white' ? '#DCE1EA' : '#F7F8FB', k: DARK, n: '#FFB21F', p: '#FF9DB8', t: WHITE, a: '#35B8E8' }
}

export const ACCESSORIES = ['none', 'cap', 'glasses', 'scarf', 'bow', 'headphones', 'flower'] as const
export type AccessoryName = (typeof ACCESSORIES)[number]
export type Pose = 'working' | 'quiet' | 'failed' | 'stopped' | 'finished'
export interface Look { body: BodyName; colour: ColourName; accessory: AccessoryName; activity: ActivityName }

const NAMED: Record<string, [BodyName, ColourName, ActivityName]> = {
  'fullstack-engineer': ['beaver', 'blue', 'hammer'],
  'task-checker': ['owl', 'green', 'clipboard'],
  'qa-bug-hunter': ['frog', 'red', 'net'],
  'sales-marketing-master': ['parrot', 'yellow', 'megaphone'],
  'security-auditor': ['armadillo', 'steel', 'torch'],
  'ux-ui-designer': ['chameleon', 'pink', 'easel'],
  'improvement-master': ['ox', 'purple', 'weights'],
  'devops-engineer': ['octopus', 'teal', 'servers'],
  'solution-architect': ['bear', 'white', 'chocolate'],
  'general-purpose': ['raccoon', 'lime', 'fishing'],
}

// The order of these lists decides what a name turns into, so only ever add to the end of a new list.
export const GENERATED_BODIES: BodyName[] = ['cat', 'rabbit', 'penguin', 'hedgehog', 'turtle', 'elephant', 'dragon', 'whale']
const GENERATED_ACTIVITIES: ActivityName[] = ['laptop', 'book', 'magnifier', 'watering', 'broom', 'potion', 'juggling', 'drum']
const COLOUR_NAMES = Object.keys(COLOURS) as ColourName[]
const WORN = ACCESSORIES.slice(1)

/** FNV-1a: small, and the same on every computer. */
export function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}
const pick = <T>(list: readonly T[], seed: string): T => list[hash(seed) % list.length]!

const isKey = <T extends object>(map: T, key: string | undefined): key is Extract<keyof T, string> => key !== undefined && Object.hasOwn(map, key)

export function lookOf(agentType: string, chosen: MascotChoice = {}): Look {
  const named = Object.hasOwn(NAMED, agentType) ? NAMED[agentType] : undefined
  const look: Look = named
    ? { body: named[0], colour: named[1], accessory: 'none', activity: named[2] }
    : {
        body: pick(GENERATED_BODIES, `body ${agentType}`), colour: pick(COLOUR_NAMES, `colour ${agentType}`),
        accessory: pick(WORN, `accessory ${agentType}`), activity: pick(GENERATED_ACTIVITIES, `activity ${agentType}`),
      }
  // Choices come from a settings file, so each part is checked.
  if (isKey(BODIES, chosen.body)) look.body = chosen.body
  if (isKey(COLOURS, chosen.colour)) look.colour = chosen.colour
  look.accessory = ACCESSORIES.find((a) => a === chosen.accessory) ?? look.accessory
  if (isKey(ACTIVITIES, chosen.activity)) look.activity = chosen.activity
  return look
}

/** Looks for agents shown together. When two would look alike, the later one changes colour, and body once the colours run out. A look the user chose always stays. */
export function looksFor(agentTypes: string[], chosen: Record<string, MascotChoice>): Map<string, Look> {
  const looks = new Map<string, Look>()
  const used = new Set<string>()
  const keyOf = (l: Look) => `${l.body} ${l.colour}`
  const isChosen = (type: string) => Object.hasOwn(chosen, type)
  for (const type of [...agentTypes.filter(isChosen), ...agentTypes]) {
    if (looks.has(type)) continue
    let look = lookOf(type, isChosen(type) ? chosen[type] : undefined)
    if (!isChosen(type) && used.has(keyOf(look))) {
      const from = COLOUR_NAMES.indexOf(look.colour)
      const bodies = [look.body, ...GENERATED_BODIES]
      const others = bodies.flatMap((body) => COLOUR_NAMES.map((_, i): Look => ({ ...look, body, colour: COLOUR_NAMES[(from + i) % COLOUR_NAMES.length]! })))
      look = others.find((l) => !used.has(keyOf(l))) ?? look
    }
    used.add(keyOf(look))
    looks.set(type, look)
  }
  return looks
}

export function poseOf(status: Status): Pose {
  if (status === 'working' || status === 'long-step') return 'working'
  return status === 'ended' ? 'quiet' : status
}
