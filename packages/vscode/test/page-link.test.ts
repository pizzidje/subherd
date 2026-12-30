import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Board } from '@subherd/engine/browser'
import type { Shown } from '@subherd/host/protocol'
import { SIGN_EVERY, type FromPage } from '../src/messages.js'
import { PageLink } from '../src/page-link.js'

const live: Shown = { connection: 'live', board: { projects: [] } as unknown as Board }
let sent: FromPage[], link: PageLink, seen: Shown[]
const checks = (n: number) => { for (let i = 0; i < n; i++) vi.advanceTimersByTime(SIGN_EVERY) }
const state = () => seen.at(-1)?.connection
beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); sent = []; seen = []; link = new PageLink((m) => { sent.push(m) }); link.onShown((s) => { seen.push(s) }) })
afterEach(() => { vi.useRealTimers() })

test('passes on what it hears, also to those who listen later, until they stop', () => {
  expect(seen).toEqual([]); link.hear({ type: 'shown', shown: live }); expect(seen).toEqual([live])
  const late: Shown[] = []; const stop = link.onShown((s) => { late.push(s) }); expect(late).toEqual([live]); stop(); link.hear({ type: 'shown', shown: live }); expect(late).toHaveLength(1); expect(seen).toHaveLength(2)
})
test('answers reach the call they belong to, and an answer to an earlier page reaches none', async () => {
  const first = link.call('getHistory', []), second = link.call('rate', ['a1', 'up']); const [a, b] = sent as { id: number }[]; expect(sent[0]).toEqual({ type: 'call', id: a!.id, method: 'getHistory', args: [] })
  link.hear({ type: 'reply', id: 0, value: 'old' }); link.hear({ type: 'reply', id: b!.id, failed: true }); link.hear({ type: 'reply', id: a!.id, value: 'a' }); expect(await first).toBe('a'); await expect(second).rejects.toThrow('could not answer')
  vi.setSystemTime(2_000_000); void new PageLink((m) => { sent.push(m) }).call('getHistory', []); expect((sent.at(-1) as { id: number }).id).toBeGreaterThan(b!.id)
})
test('with signs of life nothing changes, however long nothing else comes', () => { link.hear({ type: 'shown', shown: live }); for (let i = 0; i < 50; i++) { checks(1); link.hear({ type: 'alive' }) } expect(seen).toEqual([live]) })
test('without them the numbers are old after ten seconds, waiting calls are refused, and so are new ones', async () => {
  link.hear({ type: 'shown', shown: live }); const waiting = link.call('getHistory', []); const refused = expect(waiting).rejects.toThrow('gone')
  checks(4); expect(state()).toBe('live'); checks(1); expect(seen.at(-1)).toEqual({ ...live, connection: 'lost' }); await refused
  const count = sent.length; await expect(link.call('getHistory', [])).rejects.toThrow('gone'); expect(sent).toHaveLength(count); checks(20); expect(seen).toHaveLength(2)
  const late: Shown[] = []; link.onShown((s) => { late.push(s) }); expect(late.at(-1)!.connection).toBe('lost')
})
test('a page that never got an answer says so too', () => { checks(4); expect(seen).toEqual([]); checks(1); expect(seen).toEqual([{ connection: 'lost' }]) })
test('when signs come back, it goes on by itself', () => {
  link.hear({ type: 'shown', shown: live }); checks(5); expect(state()).toBe('lost'); link.hear({ type: 'alive' }); expect(seen.at(-1)).toEqual(live)
  link.call('getHistory', []).catch(() => {}); expect(sent.at(-1)).toMatchObject({ method: 'getHistory' }); checks(4); expect(state()).toBe('live'); checks(1); expect(state()).toBe('lost'); link.hear({ type: 'shown', shown: live }); expect(state()).toBe('live')
})
test('a night asleep, or timers that run late, is no reason for an alarm', () => {
  link.hear({ type: 'shown', shown: live })
  // Asleep: the clock jumps, but the check runs only once.
  vi.setSystemTime(Date.now() + 8 * 3_600_000); checks(1); link.hear({ type: 'alive' }); expect(state()).toBe('live')
  for (let i = 0; i < 10; i++) { vi.setSystemTime(Date.now() + 60_000); checks(1); link.hear({ type: 'alive' }) }
  expect(seen).toEqual([live])
})
test('a run that was asked for early waits for the screens', () => {
  const opened: string[] = []; link.hear({ type: 'open-run', runId: 'a1' }); const stop = link.onOpenRun((id) => { opened.push(id) }); expect(opened).toEqual(['a1']); link.hear({ type: 'open-run', runId: 'a2' }); expect(opened).toEqual(['a1', 'a2'])
  stop(); link.hear({ type: 'open-run', runId: 'a3' }); expect(opened).toHaveLength(2); link.onOpenRun((id) => { opened.push(id) }); expect(opened).toEqual(['a1', 'a2', 'a3'])
})
test('why there is no add-on is passed on, also to screens that listen later, until it is there', () => {
  const heard: (string | undefined)[] = [], listen = () => link.onAddonProblem((problem) => { heard.push(problem) }); const stop = listen(); expect(heard).toEqual([undefined]); link.hear({ type: 'addon', problem: 'Full' }); expect(heard).toEqual([undefined, 'Full'])
  stop(); listen(); expect(heard.at(-1)).toBe('Full'); expect(heard).toHaveLength(3); link.hear({ type: 'addon' }); expect(heard.at(-1)).toBeUndefined(); expect(heard).toHaveLength(4)
})
