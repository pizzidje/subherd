# Subherd

See what your Claude Code subagents are doing, live, in a terminal window. For each one: whether it is working, what it
is doing now, how long it has run and how many tokens it has used. Open one for its details, rate a finished run, and
read feedback about agents that struggle.

Subherd is an independent, unofficial project. It is not made by Anthropic, and not connected with or endorsed by it.
Claude and Claude Code are Anthropic's names.

## Install

You need [Node](https://nodejs.org) 22.12 or later.

    npm install -g subherd
    subherd

Or try it without installing:

    npx subherd

`q` or Ctrl+C ends it.

## What you see

- **The live view** shows the subagents that are still at work, and new ones as they start. "Finished" holds those that
  have ended in the Claude Code sessions with an agent at work now, or else in the last one, the newest 12 per project.
  The details of an agent show the step that it is on, with its latest calls under it. When none is at work, it says so.
- **`subherd --plain`** prints the subagents of the sessions with activity in the last 24 hours, up to 15 per project,
  and ends.

## Options

| Command | What it does |
|---|---|
| `subherd` | Starts the live view. |
| `subherd --still` | Mascots don't move. |
| `subherd --no-mouse` | Leaves clicks and the wheel to the terminal, so you can mark text as usual. |
| `subherd --plain` | Prints the list once and ends. Good for screen readers and scripts. |
| `subherd addon` | Says how to install the add-on, or with `--remove` how to remove it. |
| `subherd notes off` | Switches the help for agents off. `subherd notes on` switches it on. |
| `subherd --version` | Says which version you have. |
| `subherd --help` | Shows the options and keys. |

## Keys

| Key | What it does |
|---|---|
| Arrows | Move between agents, or scroll |
| Page Up, Page Down | Move by a page |
| Home, End | Go to the first or the last |
| Enter | Open an agent, a list of finished runs, or the evidence for a piece of feedback |
| Esc | Go back |
| `f` | Go to the feedback and back |
| `u`, `d` | Rate a finished run as good or poor. The same key again takes it back. |
| `x`, `z` | Dismiss a piece of feedback, and undo that |
| `o` | Hide the offer to show percentages |
| `q`, Ctrl+C | Quit |

On Mac and Linux you can also click and use the wheel. While the app uses the mouse, hold Fn in Apple's Terminal or
Shift in many others to mark text, or start it with `--no-mouse`. On Windows the app doesn't use the mouse.

## The add-on: percentages, and help for agents

Claude Code doesn't log how far a subagent is. A small add-on asks every subagent to write down its steps, and Subherd
then shows a percentage. **It costs tokens in every project:** about 250 more each time a subagent calls Claude, which
is about once per tool call. Most are read from the cache. The steps that it writes come on top. With 50 calls that
makes about 12,500 to 17,500 tokens. This is calculated, not measured.

The add-on also helps an agent in trouble: when the same call has failed three times, the agent gets a short note, and
may write one line about what would have prevented it. Subherd shows you that line as a suggestion. The note and the
answer use some more tokens, which are read again at each later call of that run. `subherd notes off` switches this
off, `subherd notes on` switches it on again, and `subherd notes` says which it is. The percentages stay.

All of this happens inside your own Claude Code. It counts toward your subscription's limits, or is billed to the API key
that you set up there. Subherd asks for no login and no key.

    subherd addon

This prepares the add-on and prints the commands that install it. You run them yourself, in a terminal (on Windows, in
PowerShell). Sessions that are already open don't have it. The help needs Node 22.12 or later, as this app does.
Everything else works without the add-on.

    subherd addon --remove

prints the commands that remove it. The add-on also adds `/subherd:open` to Claude Code, which opens this app in a window
of its own. If you use `npx`, `pnpm dlx`, `yarn dlx` or `bunx`, put it before these commands too, as in
`npx subherd addon`.

## What it reads, and what it doesn't do

- It reads Claude Code's logs in `~/.claude` (or `CLAUDE_CONFIG_DIR`), your agent files there and in your projects'
  `.claude/agents`, the notes of an improvement agent (a subagent of your own that scores the others) if you use one,
  and whether the add-on is installed (`plugins/installed_plugins.json` there, or in the folder that
  `CLAUDE_CODE_PLUGIN_CACHE_DIR` names). Only `subherd addon` opens Claude Code's `settings.json`, to see whether the
  add-on is switched off. It never changes, moves or deletes anything there.
- It sends nothing. It makes no network requests, has no accounts and no tracking, and doesn't look for updates.
- It never starts Claude Code and uses no Claude tokens. Only the add-on costs tokens, if you install it. With it, your
  subagents also get the add-on's own fixed sentences.

Token numbers are "at least", because Claude Code doesn't log every request.

## Your data

Subherd keeps its own files in `~/.subherd` (or `SUBHERD_HOME`):

- A small summary of each subagent run it finds in Claude Code's logs, old runs too: the agent's name, the run's short
  title (which Claude wrote from the task), the path of the project's folder, times, status and tokens.
  No prompts, commands or results. After a run with trouble it also holds the line that the agent wrote about it,
  which can name a file or a command. A summary stays after Claude Code's logs are gone, until you delete it.
- Your ratings and choices.
- A copy of the add-on, once you ask for it, and a small record of which runs got a note.

## Update and remove

    npm install -g subherd@latest

To remove it, first run `subherd addon --remove` and the commands it prints, if you installed the add-on. Then:

    npm uninstall -g subherd

Deleting the folder `~/.subherd` removes what it saved.

## What it needs

- Node 22.12 or later
- Claude Code on the same computer. Over SSH, start Subherd on the computer where Claude Code runs.
- A terminal window of at least 40 columns and 12 lines

This is an early version. It has been used by hand only on a Mac.
