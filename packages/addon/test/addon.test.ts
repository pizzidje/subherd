import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const root = join(import.meta.dirname, '..')
const json = (...p: string[]) => JSON.parse(readFileSync(join(root, ...p), 'utf8'))

test('manifest names the plugin and its version', () => {
  const m = json('.claude-plugin', 'plugin.json')
  expect(m.name).toBe('subherd')
  expect(m.version).toMatch(/^\d+\.\d+\.\d+(-beta\.\d+)?$/)
})

test('SubagentStart prints the checklist file without needing Node', () => {
  const hook = json('hooks', 'hooks.json').hooks.SubagentStart[0].hooks[0]
  expect(hook.type).toBe('command')
  expect(hook.command).toBe('cat "${CLAUDE_PLUGIN_ROOT}/hooks/checklist.json"')
})

test('checklist instruction is valid hook output, short and ASCII', () => {
  const out = json('hooks', 'checklist.json').hookSpecificOutput
  expect(out.hookEventName).toBe('SubagentStart')
  expect(out.additionalContext).toContain('[[plan]]')
  expect(out.additionalContext).toContain('[[step 1/')
  expect(out.additionalContext).toMatch(/^[\x00-\x7F]+$/)
  expect(out.additionalContext.length).toBeLessThan(1200)
})

test('its only command is the one that opens the dashboard, and only people can call it', () => {
  expect(readdirSync(join(root, 'skills'))).toEqual(['open'])
  expect(readFileSync(join(root, 'skills', 'open', 'SKILL.md'), 'utf8')).toMatch(/^---\nname: open\n[\s\S]*\ndisable-model-invocation: true\n/)
})
