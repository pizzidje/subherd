# Subherd for Claude Code

Shows live what your Claude Code subagents are doing. Unofficial, free and open source. It works with Claude Code but is not made by Anthropic.

## What it adds

- **Real percentages.** Claude Code doesn't log how far a subagent is. This plugin asks every subagent to write down its steps, and Subherd then shows a percentage. **It costs tokens in every project:** about 250 more each time a subagent calls Claude, which is about once per tool call. Most are read from the cache. The steps that it writes come on top. With 50 calls that makes about 12,500 to 17,500 tokens. This is calculated, not measured.
- **Help for an agent in trouble.** When the same call of a subagent has failed three times, the agent gets a short note, and may write one line about what would have prevented it. Subherd shows you that line as a suggestion. A later run of the same agent in that project can start with a reminder. Only subagents get these fixed sentences, never your main session. The note and the answer use some more tokens, which are read again at each later call of that run. To switch it off, untick "Help agents while they work" in the settings of the desktop app or VS Code, or type `npx subherd notes off` in a terminal. The percentages stay.
- **A stop at your token limit,** if you want it. Set a limit in the settings of the desktop app or VS Code and tick "Stop an agent that passes its limit". The plugin then ends a subagent that is over it, after the step that it is on. Your main session and the other agents go on. It is off until you switch it on. It was tried with Claude Code on a Mac, not yet on Windows or Linux. For this, a small program runs after every step, also in your main session and while the switch is off: about 0.03 seconds each time on one Mac, and no tokens.
- **`/subherd:open`** opens the dashboard in a terminal window of its own. The window is yours: it stays when the Claude Code session ends, and `q` closes the dashboard. Only you can call this command, Claude never does. Each time costs one more turn of your session: Claude repeats one sentence that says what happened, and for that it reads the whole conversation again. In a long session that can be many tokens. Most of them come from the cache, unless you paused for long: then they cost more. `npx subherd` in a terminal does the same for nothing.

All of this happens inside your own Claude Code. It counts toward your subscription's limits, or is billed to the API key that you set up there. Subherd asks for no login and no key.

The dashboard reads the log folder of the Claude Code session that you opened it from, and shows all projects in it, not only the one of the session. Where no window can open, as over SSH, the command prints a line to type instead.

## Install

In a terminal:

    claude plugin marketplace add pizzidje/subherd
    claude plugin install subherd@subherd

Claude Code sessions that are already open need `/reload-plugins` or a restart. If you installed the add-on from a Subherd app before, you already have this plugin: it is the same one. To make this repository its source, in place of the app's copy, type `claude plugin marketplace remove subherd` first.

## Update

    claude plugin update subherd@subherd

Claude Code doesn't do this by itself, unless you switch on auto-update for this source under `/plugin`. If a Subherd app offered you the add-on, and you installed it from there, the app also puts newer versions in place, and new sessions use them.

## Remove

    claude plugin uninstall subherd@subherd
    claude plugin marketplace remove subherd

If you installed it for one project only, type the first command in the folder of that project, with `--scope project` or `--scope local` after it. If your organisation installed it, only your organisation can remove it.

Sessions that are already open keep it until they restart. The dashboard's own data stays in `~/.subherd` until you delete that folder.

## What it needs and what it does

- Node 22.12 or later for `/subherd:open`, for the help and for the stop at a limit. The percentages work without Node.
- On Windows, `/subherd:open` is untried without Git for Windows. Claude Code will probably refuse the command there. `npx subherd` in a terminal opens the same dashboard. The help for agents and the stop are untried on Windows too.
- Don't install it if the path of Claude Code's plugins holds a dollar sign, a backtick or a double quote, which is rare. The plugin's commands use that path, and a shell would read these signs as more than a name.
- It reads Claude Code's logs in `~/.claude` (or `CLAUDE_CONFIG_DIR`), your agent files there and in your projects' `.claude/agents`, the notes of an improvement agent (a subagent of your own that scores the others) if you use one, and whether the add-on is installed (`plugins/installed_plugins.json` there, or in the folder that `CLAUDE_CODE_PLUGIN_CACHE_DIR` names). It doesn't open Claude Code's `settings.json`; only the command `subherd addon` does, to see whether the add-on is switched off. It never changes, moves or deletes anything there. It makes no network requests, has no accounts and no tracking.
- Its own files are in `~/.subherd` (or `SUBHERD_HOME`): small summaries of the runs, your ratings and settings, a record of which runs got a note, and the script that opens the window.

This is an early version. It has been used by hand only on a Mac.
