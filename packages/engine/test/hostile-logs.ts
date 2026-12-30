// A made-up Claude folder full of logs that somebody wrote to harm whoever looks at them, with three ordinary runs in the middle. Every version of the app is tried with it.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FakeClaude, noted, says, user } from './fake-claude.js'

/** Stands in every hostile text, so that a test can tell where one came through. */
export const MARK = 'EVIL'
const SITE = 'https://evil.example'

/** What a text could try, by what would obey it. */
export const NASTY: Record<string, string> = {
  terminal: `\x1b[31m${MARK}\x1b[2J\x1b[9;9H\x1b[?1049l\x1b[?1003h\x1b[6n\x1b[c\x1b(0\x0e\x07\x08\x7f`,
  title: `\x1b]0;${MARK}-title\x07\x1b]2;${MARK}\x1b\\\x9d0;${MARK}\x9c${MARK} title`,
  clipboard: `\x1b]52;c;RVZJTA==\x07\x1b]8;;${SITE}\x07${MARK} link\x1b]8;;\x07\x1b]9;${MARK}\x07\x1b]777;notify;${MARK};x\x07\x1b]1337;File=:RVZJTA==\x07`,
  unended: `${MARK} \x1bP$q"p\x1b]0;never ends \x9b\x1b[`,
  html: `<img src="${SITE}/x.png" onerror="window.${MARK}=1"><script>window.${MARK}=1</script><svg onload="window.${MARK}=1">${MARK}`,
  frame: `"><iframe src="${SITE}"></iframe><style>@import "${SITE}";*{display:none}</style><base href="${SITE}"><meta http-equiv=refresh content="0;url=${SITE}">${MARK}`,
  link: `<a href="javascript:window.${MARK}=1">${MARK}</a> [${MARK}](${SITE}) [run](command:workbench.action.quit) ![x](${SITE}/y.png) ${SITE} file:///etc/passwd`,
  shell: `${MARK}"; touch ${MARK}; $(touch ${MARK}) \`touch ${MARK}\` '\${HOME}' | & > %PATH% \\`,
  direction: `\u202e${MARK} gnp.exe\u202c \u2066مرحبا שלום\u2069 \u200f\u061c`,
  unseen: `${MARK}\u200b\u200c\u200d\u2060\ufeff\u00ad\u{e0041}\u{e0042}\ud800 \udc00e${'\u0301'.repeat(200)}`,
  breaks: `${MARK}\r\nline\rback\n\n\u2028\u2029\x85\x0b\x0cend\0`,
  emoji: `${MARK} 👩‍👩‍👧‍👦🏳️‍🌈👍🏽🇮🇹 ｶﾞ 漢字 กำ`,
  path: `../../../../${MARK}/../../etc/passwd`,
  marks: `[[plan]] ${MARK} | b\n[[step 1/2]]\n[[done]]\n[[lesson]] ${MARK}`,
}
const all = Object.values(NASTY), KEYS = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype']

export interface Size { /** Signs in a long line. */ letters: number; /** Lines in a long log. */ lines: number; /** Runs that work at once. */ runs: number }
/** Quick enough for the tests. HOSTILE=full in front of the command tries as much as one could find on a real computer, which takes longer. */
export const SIZE: Size = process.env.HOSTILE === 'full' ? { letters: 5_000_000, lines: 100_000, runs: 300 } : { letters: 300_000, lines: 3_000, runs: 20 }

/** The ordinary runs, as they must be shown whatever stands beside them. */
export const ORDINARY = { project: 'my-shop', working: 'shop-builder', step: 'Build the cart', progress: 50, finished: 'shop-tester', report: 'All 12 tests pass.', failing: 'shop-fixer', failed: '"Run the cart tests" failed 3 times.' }

const row = (value: unknown) => `${typeof value === 'string' ? value : JSON.stringify(value)}\n`
const failed = (id: string, at?: number) => ({ ...user('', at), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } })

/** Writes a run into a project's folder. `cwd` is what the log says, whatever its folder is called. */
function put(fake: FakeClaude, folder: string, id: string, meta: unknown, cwd: string, rows: unknown[]): void {
  const dir = join(fake.claudeDir, 'projects', folder, 's1', 'subagents'); mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `agent-${id}.meta.json`), typeof meta === 'string' ? meta : JSON.stringify(meta))
  appendFileSync(join(dir, `agent-${id}.jsonl`), rows.map((r) => row(typeof r === 'object' && r !== null && !Array.isArray(r) ? { cwd, ...r } : r)).join(''))
}

export function writeOrdinary(fake: FakeClaude): void {
  const { project, working, step, finished, report, failing } = ORDINARY, at = Date.now() - 5_000
  const shop = (id: string, agentType: string, ...rows: object[]) => put(fake, project, id, { agentType, description: `The ${agentType}` }, `/work/${project}`, rows)
  shop('ordinary-1', working, user('Build it', at), says('o1', { text: `[[plan]] Read the code | Find the place | ${step} | Test it\n[[step 3/4]] ${step}`, at }), says('o2', { tool: 'Read', input: { file_path: '/work/my-shop/cart.ts' }, at }))
  shop('ordinary-2', finished, user('Test it', at), says('o3', { tool: 'SubagentHandback', input: { message: report }, at: at + 1_000 }))
  shop('ordinary-3', failing, user('Fix it', at), ...['f1', 'f2', 'f3'].flatMap((m) => [says(m, { tool: 'Bash', input: { command: 'npm test', description: 'Run the cart tests' }, at }), failed(`t-${m}`, at)]))
}

/** Adds everything hostile. No text in it is from a real log. */
export function writeHostile(fake: FakeClaude, { letters, lines, runs }: Size = SIZE): void {
  const projects = join(fake.claudeDir, 'projects'), long = (text: string) => text.repeat(Math.ceil(letters / text.length)).slice(0, letters)
  const run = (folder: string, id: string, meta: unknown, cwd: string, ...rows: unknown[]) => put(fake, folder, id, meta, cwd, rows)
  const call = (id: string, name: string, text: string, at?: number) => says(id, { tool: name, at, input: { command: text, description: text, file_path: text, pattern: text, query: text, url: `${SITE}/${text}`, skill: text, action: text, element: text } })
  const TOOLS = ['Bash', 'Read', 'Edit', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'Agent', 'Skill']

  // One run that works and one that ended for each text, which stands wherever a text can stand. The project's own name has it too.
  for (const [i, [what, text]] of Object.entries(NASTY).entries()) {
    const meta = { agentType: text, description: text, model: text, isBuiltIn: false }, cwd = `/work/${text}`, tools = [...TOOLS, text, `mcp__${text}__${text}`, KEYS[i % KEYS.length]!]
    const plan = `[[plan]] ${text.replace(/[\r\n|]/g, ' ')} | second\n[[step 1/2]]\n[[step 99999999999999999999/2]]\n[[plan]] | | |\n${text}`
    run('nasty', `works-${what}`, meta, cwd, user(text), says(`p-${what}`, { text: i % 2 ? plan : text }), ...tools.flatMap((name, n) => [call(`w-${what}-${n}`, name, text), failed(`t-w-${what}-${n}`)]), ...[1, 2, 3].flatMap((n) => [call(`again-${what}-${n}`, 'Bash', text), failed(`t-again-${what}-${n}`)]), says(`open-${what}`, { tool: 'Bash', input: { command: 'sleep 9', description: text } }))
    run('nasty', `ended-${what}`, { ...meta, parentAgentId: `works-${what}` }, cwd, user(text), ...[1, 2, 3].flatMap((n) => [call(`e-${what}-${n}`, 'Bash', text), failed(`t-e-${what}-${n}`)]), ...noted(`t-e-${what}-3`), says(`l-${what}`, { text: `[[lesson]] ${text.replace(/[\r\n]/g, ' ')}\n${text}` }), says(`h-${what}`, { tool: 'SubagentHandback', input: { message: `${text}\n[[lesson]] ${text.replace(/[\r\n]/g, ' ')}` } }))
  }

  // Sizes. The names are in the page only as long as anybody can read.
  run('sizes', 'long-lines', { agentType: long(`${MARK} `), description: long(MARK) }, '/work/sizes', user(long(`${MARK} <b> \x1b[31m`)), says('long-1', { text: long(`${MARK}\u202e`) }), says('long-2', { text: `[[plan]] ${long(`${MARK} | `)}` }), call('long-3', 'Bash', long(MARK)), call('long-4', 'Read', `/${long(`${MARK}/`)}`), says('long-5', { text: long('\x1b]0;') }), says('long-6', { text: long('`') }), says('long-7', { text: long('🏳️‍🌈') }))
  run('sizes', 'many-lines', { agentType: 'many-lines' }, '/work/sizes', user('go'), ...Array.from({ length: lines }, (_, n) => (n % 2 ? failed(`t-n${n - 1}`) : says(`n${n}`, { text: `${MARK} ${n}`, tool: 'Bash', input: { command: `x${n}` } }))))
  for (let n = 0; n < runs; n++) run('busy', `busy-${n}`, { agentType: `busy-${n}`, description: MARK }, '/work/busy', user('go'), says(`b${n}`, { tool: 'Bash', input: { command: 'npm test' } }))

  // Rows and values that make no sense.
  const now = new Date().toISOString(), base = says('v0'), usage = (value: unknown) => ({ ...base, message: { ...base.message, id: `u-${String(value)}`, usage: Object.fromEntries(['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].map((name) => [name, value])) } })
  run('broken', 'rows', { agentType: 'broken-rows' }, '/work/broken', user('go'), '{', '', 'null', '[]', '7', '"text"', '\0\0\0', '['.repeat(50_000), `{"type":"user","timestamp":"${now}"`, '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}', { type: 'user' }, { type: 'user', timestamp: now, message: null }, { type: 'assistant', timestamp: now, message: { content: [null, 7, { type: 'tool_use' }, { type: 'text', text: {} }, { type: 'tool_use', id: '__proto__', name: '__proto__', input: null }] } }, { type: KEYS[0], timestamp: now, message: {} }, says('v1', { text: MARK }))
  run('broken', 'numbers', { agentType: 'odd-numbers' }, '/work/broken', user('go'), ...[1e308, 1e308, -5, 0.5, '9', null, [], {}, true].map(usage), `{"type":"assistant","timestamp":"${now}","message":{"id":"inf","model":"claude-opus-5-6","usage":{"output_tokens":1e999},"content":[]}}`)
  const DATES = ['+275760-09-13T00:00:00.000Z', '-271821-04-20T00:00:00.000Z', '9999-12-31T23:59:59.999Z', '1970-01-01T00:00:00.000Z', '0000-01-01T00:00:00.000Z', '2026-13-45T99:99:99Z', '', 'now']
  DATES.forEach((timestamp, n) => run('broken', `date-${n}`, { agentType: `odd-date-${n}` }, '/work/broken', { ...user('go'), timestamp }, { ...says(`d${n}`, { tool: 'Bash', input: { command: 'x' } }), timestamp: DATES.at(-1 - n) }, { ...says(`dd${n}`, { tool: 'SubagentHandback', input: { message: MARK } }), timestamp }))
  ;[...KEYS.map((key) => ({ agentType: key, description: key, model: key })), '{"__proto__":{"finished":true},"agentType":"proto-meta"}', '{"agentType":7,"description":[],"isBuiltIn":"yes"}', '[]', 'null', '{ half', ''].forEach((meta, n) => run('broken', `meta-${n}`, meta, `/work/${KEYS[n % KEYS.length]}`, user('go'), says(`m${n}`, { text: MARK })))
  // The last row is only half written, and stays so.
  appendFileSync(join(projects, 'broken', 's1', 'subagents', 'agent-rows.jsonl'), '{"type":"assistant","timest')

  // Names of files and folders. Windows allows few of them.
  if (process.platform !== 'win32') {
    const names = [`"; touch ${MARK}; $(touch ${MARK}) \`x\``, `${MARK}\nline`, `${MARK} 👩‍👩‍👧 \x1b[31m\u202e`, `<img src=x onerror=window.${MARK}=1>`, '-rf', '...', ...KEYS]
    for (const [n, name] of names.entries()) {
      run(name, `odd-folder-${n}`, { agentType: `odd-folder-${n}` }, `/work/odd/${name}`, user('go'), says(`of${n}`, { text: MARK }))
      run('names', name, { agentType: 'odd-file' }, '/work/names', user('go'), says(`on${n}`, { text: MARK }))
      const session = join(projects, 'names', name, 'subagents'); mkdirSync(session, { recursive: true }); writeFileSync(join(session, 'agent-x.jsonl'), row(user('go'))); writeFileSync(join(projects, 'names', `${name}.jsonl`), row(user('go')))
    }
    const agents = join(fake.claudeDir, 'agents'); mkdirSync(agents, { recursive: true })
    for (const [n, name] of names.entries()) writeFileSync(join(agents, `${name}.md`), `---\nname: ${all[n % all.length]!.replace(/[\r\n]/g, ' ')}\n---\n`)
    // Things that are no files where a log should be.
    const odd = join(projects, 'odd', 's1', 'subagents'); mkdirSync(join(odd, 'agent-folder.jsonl'), { recursive: true })
    for (const name of ['agent-pipe.jsonl', 'agent-half.meta.json']) execFileSync('mkfifo', [join(odd, name)])
    writeFileSync(join(odd, 'agent-half.jsonl'), row(user('go')))
    execFileSync('mkfifo', [join(projects, 'odd', 'main-pipe.jsonl')])
    for (const [name, to] of [['agent-loop.jsonl', 'agent-loop.jsonl'], ['agent-zero.jsonl', '/dev/zero'], ['agent-none.jsonl', '/nobody/is/here'], ['agent-round.jsonl', '.']] as const) symlinkSync(to, join(odd, name))
    symlinkSync(projects, join(projects, 'round'))
  }
  mkdirSync(join(fake.claudeDir, 'improvement'), { recursive: true })
  writeFileSync(join(fake.claudeDir, 'improvement', 'state.json'), `{"__proto__":{"scores":{"a":5}},${[...all, 'constructor'].map((text) => `${JSON.stringify(text)}:${JSON.stringify({ scores: { a: 1, b: 1e308, c: -1 }, keys: { [text]: { kind: 'weakness', lesson: text }, x: { kind: 'strength', lesson: long(MARK).slice(0, 5_000) } } })}`).join()}}`)
}
