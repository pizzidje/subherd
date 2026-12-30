# How accurate the numbers are, and how fast it is

[How it works](how-it-works.md) explains what the numbers mean. This page says how they were checked, and what isn't proven.

## In short

- On several hundred real subagent runs, a separate count of the same logs found 0 differences. That check covers subagent runs, not the sessions that started them.
- The logs don't contain everything. **Totals are "at least", never exact.**

You can repeat the first check with your own logs, from [the source code](../CONTRIBUTING.md): `npm run check-totals`. It only reads them, and prints counts and the IDs of runs.

## What the logs leave out

**Requests that were sent again.** A small share of requests has no answer in the log. Nearly all of these were followed by an identical copy, so they are retries and not lost work. The log doesn't say whether the first copy used tokens. In one session with many of them, Claude Code's own total was clearly higher than the log, which suggests that some do.

**Answers that were cut off.** Claude Code logs them with a placeholder of a few output tokens. This was rare.

**Requests that Claude Code makes for itself.** Small ones in the background don't seem to be in the logs.

**Not left out: shortened conversations.** When a conversation gets long, Claude Code summarises it in a separate request. That one isn't in the agent's log but in another file, `subagents/model-calls/calls.jsonl.record`. Subherd reads it and counts it for the agent it belongs to.

## Compared with Claude Code's own totals

Claude Code sometimes writes down its own total for a session, for each model.

- Where only subagents had used a model, the totals matched exactly, or Claude Code counted some extra input that belongs to no subagent.
- For the main sessions, the logs mostly held fewer tokens than Claude Code counted, sometimes far fewer. Most of the difference was cheap reading from the cache.

So a subagent's total is close to complete, and a session's total can be clearly too low.

## Speed

Measured with made-up agents on a Mac with little else running, each figure only once or a few times. Your computer will give other numbers.

How much of one processor core each version uses:

| Load | Desktop app | VS Code extension | Terminal app |
|---|---|---|---|
| Normal use: 3 agents, each writing a line every 2 seconds | not measured | 4.0% | 1.3% |
| Far more than normal: 12 agents, each writing 5 lines a second | about 6%, and 8 to 10% on a busy computer | 6.6% | 3.1% |

The target is under 5%. **Under the heavy load, the desktop app and the VS Code extension miss it.** The figure of the desktop app is older than the others, from before the last changes to the part that reads the logs. The figure for VS Code is what the extension adds to VS Code itself.

- A new agent is on the screen after up to about half a second. The target is one second.
- A new step of an agent shows after up to about half a second. When the system doesn't report the change, it can take up to 2 seconds.
- A made-up log of 67 MB opened in 0.09 seconds in the desktop app, and nothing froze meanwhile.
- The plugin's own program ran for about 40 milliseconds at the start of a subagent, and for 50 to 85 after a failed call, with a log of 5 MB. Node's own start is part of that. The target is at most 100.

[CONTRIBUTING.md](../CONTRIBUTING.md#measure-the-speed) says how to measure again.

## Keyboard and screen readers

Every screen of the desktop app works by keyboard, with a visible ring around what has the focus. If your system asks for less motion, nothing in the cards moves. At 200% zoom nothing runs off the side.

## Not proven yet

- The live percentage in long runs of real subagents. It was watched on a few small ones only, and otherwise tried with made-up logs.
- The [help for agents](how-it-works.md#how-well-the-help-works) in real work, and whether it makes agents better. It was only tried in small tests with Claude Haiku and made-up tasks.
- [What the plugin costs](how-it-works.md#what-the-plugin-costs) in a long run, and with other models. Only the note was measured well enough to use, the rest is calculated.
- Reading with a screen reader. The names and roles it reads were checked, but nobody has listened to them yet.
- Use by hand on Windows and on Linux. The automatic tests run there, on GitHub's machines.
- A Mac with an Intel chip.
- VS Code 1.101, the oldest version that the extension should work with, on Mac and Windows. The tests in a real VS Code window ran with it on Linux only, and with a newer version on all three. The tests that install the packed extension first have run on a Mac only.
- The terminal app in most terminals. They differ in colours, in the width of characters and in how they handle the mouse.
- A real second computer: the VS Code extension over SSH, in a container or in WSL, and the terminal app over SSH.
- Removing the plugin with a real Claude Code, except once on a Mac. The automatic tests use a stand-in for Claude Code.
