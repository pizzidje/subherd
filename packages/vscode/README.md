# Subherd

See what your Claude Code subagents are doing, live, inside VS Code. For each one: whether it is working, what it is
doing now, how long it has run and how many tokens it has used. It shows the agents of all your projects, not only of the
folder that is open.

Subherd is an independent, unofficial project. It is not made by Anthropic, and not connected with or endorsed by it.
Claude and Claude Code are Anthropic's names.

![VS Code with the Subagents list in the side bar beside the dashboard, showing five made-up agents at work](../../docs/pictures/vscode.png)

The percentages, the checklists and the help for agents in trouble need a small add-on, which costs tokens: see
[What costs tokens](#what-costs-tokens).
Everything else works without it.

## Open it

- Click the **Subagents** icon in the activity bar. The list shows the agents at work and, in closed groups, the finished
  ones. The number on the icon is how many are running. A click on an agent opens its details.
- The dashboard is a tab beside your code. Open it with the button above the list, or run **Subherd: Open Dashboard**
  from the Command Palette. It has the agents, their mascots (small drawn characters, one for each agent), feedback about
  agents that struggle, the history and the settings.

"Finished" holds the runs that have ended in the Claude Code sessions with an agent at work now, or else in the last
one, the newest 12 per project. All others are in the history. In the details, the step that an agent is on is open and
shows live what it does.

![The details of a run: its title, its task, its steps, with the one that it is on open and what it does in it, and beside them the tokens, the errors, the tools and the changed files](../../docs/pictures/details.png)

You need VS Code 1.101 or later, and Claude Code on the computer whose agents you want to see. This is an early version:
it has been used by hand only on a Mac.

## SSH, WSL and containers

In a remote window (SSH, WSL or a container), install Subherd there too. It runs on the remote computer, reads the logs
of that computer, and keeps its settings, ratings and history there. The add-on then uses the Claude Code of
that computer. **A real second computer, SSH, containers and WSL have not been tried yet.**

## What it reads, and what it doesn't do

- It reads Claude Code's logs in `~/.claude` (or `CLAUDE_CONFIG_DIR`), your agent files there and in your projects'
  `.claude/agents`, the notes of an improvement agent (a subagent of your own that scores the others) if you use one,
  and whether the add-on is installed (`plugins/installed_plugins.json` there, or in the folder that
  `CLAUDE_CODE_PLUGIN_CACHE_DIR` names). It doesn't open Claude Code's `settings.json`. It never changes, moves or
  deletes anything there.
- It sends nothing. It makes no network requests, has no accounts and no tracking, and doesn't look for updates. VS Code
  updates the extension.
- It never starts Claude Code. With the add-on, an agent also gets the add-on's own fixed sentences. The add-on stops an
  agent only if you set a token limit and switched that on.
- It starts when the list or the dashboard is in sight, which includes a dashboard that comes back with VS Code because
  it was in front when you closed it. It
  stops reading a minute after both are out of sight. In a remote window that lost its connection, it stops after 60 to 80 seconds.

Token numbers are "at least", because Claude Code doesn't log every request.

## What costs tokens

Watching costs nothing, and the extension never starts Claude Code. Only the add-on uses Claude tokens, once you have
installed it. It works inside your own Claude Code: what it uses counts toward your subscription's limits, or is billed to
the API key that you set up there. Subherd asks for no login and no key.

**Percentages: the add-on.** Claude Code doesn't log how far a subagent is. A small add-on asks every subagent to write
down its steps, and Subherd then shows a percentage. **It costs tokens in every project:** about 250 more each time a
subagent calls Claude, which is about once per tool call. Most are read from the cache. The steps that it writes come on
top. With 50 calls that makes about 12,500 to 17,500 tokens.
This is calculated, not measured. Until your agents write such steps, the dashboard shows the two commands that install
it, with a button to copy them. You run them yourself, in a terminal (on Windows, in PowerShell). Sessions that are
already open don't have it.

**Help for an agent in trouble: the same add-on.** When the same call of a subagent has failed three times, the agent gets
a short note, and may write one line about what would have prevented it. The dashboard shows you that line as a
suggestion. The note and the answer use some more tokens, which are read again at each later call of that run. This needs
Node 22.12 or later: without it there are percentages, but no notes. Only subagents get such notes, never your main session.

**`/subherd:open`: only when you type it.** This command of the add-on opens Subherd's terminal app in a window of its own,
and needs Node too. Each time costs one more turn of your session: Claude repeats one sentence, and for that it reads
the whole conversation again. In a long session that can be many tokens. Most of them come from the cache, unless you
paused for long: then they cost more. `npx subherd` in a terminal does the same for nothing.

## Switch them off

- The help for agents: untick "Help agents while they work" in the dashboard's settings, or type `npx subherd notes off` in
  a terminal. The percentages stay.
- The add-on: type these two commands in a terminal (on Windows, in PowerShell). The dashboard's settings show them too.

      claude plugin uninstall subherd@subherd
      claude plugin marketplace remove subherd

  If you installed it for one project only, type the first command in the folder of that project, with `--scope project`
  or `--scope local` after it. If your organisation installed it, only your organisation can remove it.

## What is saved, and where

Subherd keeps its own files in `~/.subherd` (or `SUBHERD_HOME`), which the desktop and terminal apps share: a short
summary of each run it finds in the logs (with the path of the project's folder, but no prompts, commands or results),
your settings and ratings, a copy of the add-on, and a small record of which runs got a note. After a run with trouble,
the summary also holds what the agent wrote about it, one line that can name a file or a command. A summary stays after
Claude Code's logs are gone, until you delete it.
[What it stores](../../docs/privacy.md#what-it-stores) lists every file.

## Remove everything

1. If you installed the add-on, remove it with the two commands under [Switch them off](#switch-them-off). Uninstalling
   the extension doesn't do that.
2. Uninstall the extension in the Extensions view.
3. Quit the desktop app and the terminal app, if you use them, and close or reload every VS Code window: a window that
   was open keeps the extension running, also after you uninstalled it. Then delete the folder `~/.subherd`.

The code is at [github.com/pizzidje/subherd](https://github.com/pizzidje/subherd).
