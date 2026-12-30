// Earlier versions could have a finished run reviewed by Claude. What that left behind belongs to the user: nothing reads, changes or deletes it.
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Board } from '../src/board.js'
import { Dashboard } from '../src/dashboard.js'
import { FakeClaude, says, user } from './fake-claude.js'
import { everythingIn } from './helpers.js'
import { touched } from './refuse.js'

vi.mock('node:fs/promises', async (original) => (await import('./refuse.js')).noting(await original()))

let fake: FakeClaude, app: Dashboard, board: Board
beforeEach(() => { fake = new FakeClaude() })
afterEach(async () => { await app.stop(); fake.remove() })

test('a folder with old reviews stays as it is and is never looked at, and an old switch stays in the settings', async () => {
  const folder = join(fake.dataDir, 'reviews'), old = new Date(Date.now() - 48 * 3_600_000), settings = join(fake.dataDir, 'settings.json')
  for (const [id, name, text] of [['done', 'review.json', JSON.stringify({ runId: 'done', score: 1, summary: 'It guessed.', items: [{ label: 'Instructions', what: 'No test run.', todo: 'Ask for one.' }] })], ['waits', 'run.txt', 'An old extract'], ['odd', 'review.json', '{ wrong']] as const) {
    mkdirSync(join(folder, id), { recursive: true }); writeFileSync(join(folder, id, name), text); utimesSync(join(folder, id, name), old, old)
  }
  writeFileSync(join(folder, 'done.command'), '#!/bin/sh\n'); writeFileSync(settings, JSON.stringify({ claudeReviews: false, tokenLimit: 5_000 })); const before = everythingIn(folder); expect(before).toHaveLength(7)
  for (const id of ['done', 'waits', 'odd']) { fake.meta(id, { agentType: 'dev' }); fake.add(fake.log(id), user('Fix it'), says(`h-${id}`, { tool: 'SubagentHandback', input: { message: 'All fixed' } })) }

  app = new Dashboard({ claudeDir: fake.claudeDir, dataDir: fake.dataDir }); app.onBoard((b) => { board = b }); await app.start(); await app.getHistory()
  await app.rate('done', 'up'); await app.changeSettings({ hideBuiltIn: true }); await new Promise((r) => setTimeout(r, 1_500))
  expect(JSON.stringify([await app.getDetails('done', []), board])).not.toMatch(/It guessed|No test run|review/i); expect(board.feedback.filter((i) => i.label !== 'This run')).toEqual([])
  expect(touched).toContain(settings); expect(touched.filter((path) => path.startsWith(folder))).toEqual([]); expect(everythingIn(folder)).toEqual(before)
  expect(JSON.parse(readFileSync(settings, 'utf8'))).toMatchObject({ claudeReviews: false, tokenLimit: 5_000, hideBuiltIn: true, agentNotes: true })
}, 20_000)
