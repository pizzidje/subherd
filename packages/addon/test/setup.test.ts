import { expect, test, vi } from 'vitest'
import { setup } from '../setup.mjs'

const ID = 'subherd@subherd'
interface Fake { version?: string; plugin?: 'on' | 'off'; source?: string; fail?: string }
function claude(o: Fake = {}) {
  let { plugin, source } = o
  return vi.fn((...args: string[]) => {
    const line = args.join(' ')
    if (o.fail && line.startsWith(o.fail)) return { code: 1, text: 'went wrong' }
    if (line === '--version') return o.version === '' ? { code: 1, text: '' } : { code: 0, text: `${o.version ?? '2.1.358'} (Claude Code)` }
    if (line.startsWith('plugin list')) return { code: 0, text: JSON.stringify(plugin ? [{ id: ID, enabled: plugin === 'on' }] : []) }
    if (line.startsWith('plugin marketplace list')) return { code: 0, text: JSON.stringify(source ? [{ name: 'subherd', path: source }] : []) }
    if (line.startsWith('plugin marketplace add')) source = args[3]
    if (line.startsWith('plugin marketplace remove')) source = undefined
    if (line.startsWith('plugin install')) plugin = 'on'
    if (line.startsWith('plugin uninstall')) plugin = undefined
    return { code: 0, text: '' }
  })
}
const go = async (action: string, run: ReturnType<typeof claude>, yes = true) => {
  const said: string[] = []
  const ask = vi.fn(async () => yes)
  const ok = await setup(action, { run, ask, say: (s: string) => said.push(s), folder: '/addon' })
  return { ok, ask, said: said.join('\n'), calls: run.mock.calls.map((c) => c.slice(0, 3).join(' ')) }
}
const changes = (calls: string[]) => calls.filter((c) => /add|install|remove/.test(c))

test('explains the cost, asks, installs and checks the result', async () => {
  const r = await go('install', claude())
  expect(r.ok).toBe(true); expect(r.ask).toHaveBeenCalledOnce(); expect(r.said).toMatch(/tokens/)
  expect(changes(r.calls)).toEqual(['plugin marketplace add', `plugin install ${ID}`])
})
test('changes nothing when the answer is no', async () => {
  const r = await go('install', claude(), false)
  expect(r.ok).toBe(false); expect(changes(r.calls)).toEqual([])
})
test('changes nothing when it is already installed', async () => {
  const r = await go('install', claude({ plugin: 'on', source: '/addon' }))
  expect(r.ok).toBe(true); expect(r.ask).not.toHaveBeenCalled(); expect(changes(r.calls)).toEqual([])
})
test.each([['1.0.103', /update/i], ['', /can't find/i]])('stops when Claude Code is "%s"', async (version, message) => {
  const r = await go('install', claude({ version }))
  expect(r.ok).toBe(false); expect(r.said).toMatch(message); expect(changes(r.calls)).toEqual([])
})
test('undoes a half-finished install', async () => {
  const r = await go('install', claude({ fail: 'plugin install' }))
  expect(r.ok).toBe(false); expect(r.said).toMatch(/went wrong/)
  expect(r.calls.at(-1)).toBe('plugin marketplace remove')
})
test('removes the add-on and its source', async () => {
  const r = await go('remove', claude({ plugin: 'on', source: '/addon' }))
  expect(r.ok).toBe(true); expect(changes(r.calls)).toEqual([`plugin uninstall ${ID}`, 'plugin marketplace remove'])
})
test('an unknown action only explains how to use it', async () => {
  const r = await go('nonsense', claude()); expect(r.ok).toBe(false); expect(r.calls).toEqual([])
})
test('a failed install puts back a source that was there before', async () => {
  const run = claude({ source: '/older', fail: 'plugin install' })
  expect((await go('install', run)).ok).toBe(false)
  expect(run.mock.calls.at(-1)).toEqual(['plugin', 'marketplace', 'add', '/older'])
})
test('an add-on that is switched off is reported as such, and installing switches it on', async () => {
  const run = claude({ plugin: 'off', source: '/addon' })
  const status = await go('status', run); expect(status.ok).toBe(false); expect(status.said).toMatch(/switched off/)
  expect((await go('install', run)).ok).toBe(true)
})
test('removal is only reported when the add-on is really gone', async () => {
  const r = await go('remove', claude({ plugin: 'off', fail: 'plugin uninstall' }))
  expect(r.ok).toBe(false); expect(r.said).toMatch(/went wrong/)
})
