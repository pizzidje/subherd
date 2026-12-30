import { join } from 'node:path'
import type { Score } from './feedback.js'
import { readOrdinary } from './files.js'
import { isObj } from './settings-shape.js'
import { firstOf, shorten } from './words.js'

const LONGEST_LESSON = 600

export interface AgentLessons { agentType: string; /** Its scores from 1 to 5. */ score?: { average: number; count: number }; lessons: { kind: 'strength' | 'weakness'; text: string }[] }

const values = (v: unknown): unknown[] => (isObj(v) ? Object.values(v) : [])

/** Scores and lessons that an improvement agent keeps in the Claude folder, for people who use one. Only read, never changed. */
export async function readLessons(claudeDir: string): Promise<{ scores: Score[]; lessons: AgentLessons[] }> {
  let raw: unknown
  try { raw = JSON.parse((await readOrdinary(join(claudeDir, 'improvement', 'state.json'))).toString()) } catch { /* handled below */ }
  const agents = isObj(raw) ? Object.entries(raw).filter((e): e is [string, Record<string, unknown>] => isObj(e[1])) : []
  const found = agents.map(([agentType, a]) => ({
    agentType,
    scores: values(a.scores).filter((v): v is number => typeof v === 'number' && v >= 1 && v <= 5),
    lessons: values(a.keys).flatMap((l): AgentLessons['lessons'] =>
      isObj(l) && l.status !== 'retired' && (l.kind === 'strength' || l.kind === 'weakness') && typeof l.lesson === 'string' ? [{ kind: l.kind, text: firstOf(l.lesson, LONGEST_LESSON) }] : []),
  }))
  return {
    scores: found.flatMap(({ agentType, scores }) => scores.map((value): Score => ({ agentType, value, from: 'lesson' }))),
    lessons: found.filter((f) => f.lessons.length || f.scores.length).map(({ agentType, scores, lessons }) => ({
      agentType: shorten(agentType), lessons, ...(scores.length ? { score: { average: scores.reduce((a, b) => a + b, 0) / scores.length, count: scores.length } } : {}),
    })),
  }
}
