/** Judges whether one round of a subagent's messages holds a usable checklist. */
export function scoreRun(texts) {
  let size = 0
  let marked = new Set()
  let startedLate = false
  for (const { text, toolCallsBefore } of texts) {
    for (const line of text.split('\n')) {
      const plan = /^\[\[plan\]\]\s*(.+)$/.exec(line)
      if (plan) {
        size = plan[1].split('|').filter((s) => s.trim()).length
        marked = new Set()
      }
      const step = /^\[\[step (\d+)\/(\d+)\]\]/.exec(line)
      if (step && Number(step[2]) === size) {
        if (Number(step[1]) === 1 && toolCallsBefore > 1) startedLate = true
        marked.add(Number(step[1]))
      }
    }
  }
  if (!size) return { usable: false, reason: 'no plan' }
  if (size < 2 || size > 8) return { usable: false, reason: 'plan size' }
  if (marked.size < size * 0.8) return { usable: false, reason: 'steps missing' }
  if (startedLate) return { usable: false, reason: 'marked late' }
  return { usable: true, reason: 'ok' }
}

/** Splits a subagent's log into rounds: the first task, then one for every follow-up message from the parent. */
export function roundsOf(log) {
  const list = [{ texts: [], tools: 0 }]
  const seenTools = new Set()
  for (const line of log.split('\n')) {
    let row
    try { row = JSON.parse(line) } catch { continue }
    if (row?.type === 'user' && row.origin?.kind === 'coordinator') list.push({ texts: [], tools: 0 })
    if (row?.type !== 'assistant' || !Array.isArray(row.message?.content)) continue
    const round = list.at(-1)
    for (const b of row.message.content) {
      if (b.type === 'text') round.texts.push({ text: b.text, toolCallsBefore: round.tools })
      if (b.type === 'tool_use' && !seenTools.has(b.id)) {
        seenTools.add(b.id)
        if (b.name !== 'SubagentHandback') round.tools++
      }
    }
  }
  return list
}
