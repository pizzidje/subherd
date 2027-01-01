# What Subherd reads, stores and never does

This holds for the desktop app, the VS Code extension, the terminal app and the plugin, unless it says otherwise.

## What it reads

- **Claude Code's logs** in `~/.claude`, or in the folder that `CLAUDE_CONFIG_DIR` names. They contain your prompts, your code and what Claude answered.
- **Your agent files:** `agents` in that folder, and `.claude/agents` in your projects. A file over 256 KB is left out. In a project, links that lead out of it are not followed, so a project from somebody else can't lead Subherd to your other files. Your own `agents` folder may hold links to anywhere. A project whose path starts with two slashes or backslashes is on another computer, and Subherd doesn't look for agent files there.
- **The notes of an improvement agent,** if you use one: a subagent of your own that scores the others. The file is `improvement/state.json` in Claude Code's folder.
- **Whether the plugin is installed:** `plugins/installed_plugins.json` in Claude Code's folder, or in the one that `CLAUDE_CODE_PLUGIN_CACHE_DIR` names. Nothing else from that file is kept.

What isn't an ordinary file is left out, and so is any of these files over 5 MB, except the logs.

**The plugin** runs inside Claude Code, and has two small programs of its own. One runs when a subagent starts or gets a follow-up, and after each step, also in your main session. Claude Code gives it each call of that step with its input and its result, or its error message. In your main session it stops there: it opens no file and keeps nothing. For a subagent it reads the settings and `notes` in Subherd's folder. After a failed call it also reads the last 5 MB of that subagent's log, which is usually all of it. If you switched on that [an agent is stopped at its limit](how-it-works.md#a-token-limit), it also reads the whole log of that subagent after each of its steps, and Claude Code's list of the model calls of that session, to add up the tokens. It keeps none of that text. If the help and the stop are switched off, it ends after the settings. The other one belongs to `/subherd:open`, and starts the terminal app when you type that command.

Claude Code's `settings.json` can hold keys, so the dashboard doesn't open it. Only the command `subherd addon` does, to see whether the plugin is switched off, and it keeps nothing else from it.

**It never changes, moves or deletes anything in these places.**

## What you see on the screen

A card shows the title of the run and a few words about what the agent is doing, such as "Reading cart.ts". Some of these words come straight from the log: the step that the agent wrote down, the name of a file, the words of a search in your files or on the web, the name of a website or a skill, the title of an agent that it starts, and what it says about a call to a connected service. For a command the card shows the description that the agent gave it, or the name of the program, but not the whole command, because that can hold a password. The details of a run show more: the task, the agent's messages and its result, straight from the log, and for each action the tool with the full path of the file, or only the program of a command. Think of that before you share your screen or a picture of it.

## What it stores

What Subherd itself writes is in the folder `.subherd` in your home folder, or in the one that `SUBHERD_HOME` names. All versions share it.

| Name | Holds |
|---|---|
| `summaries` | One small file for each run that it finds in the logs, old runs too: the agent, the run's short title (Claude wrote it from the task), the project's path, times, status, model, tokens, and how many tool calls it made. For the task and each follow-up also the agent, status, duration, tokens and whether it had a list of steps. And the kinds of problems that Subherd found, such as a command that kept failing, with the IDs of the calls they point to. No prompts, commands or results. After a run with trouble also [the lesson](how-it-works.md#help-for-an-agent-in-trouble): one line in the agent's own words, at most 300 characters. It can name a file or a command. |
| `ratings` | Your thumbs up and down. |
| `notes` | From the plugin: a small file for each run in which an agent got a note, and an empty one beside it once a later run got the reminder. The name holds the ID of the run and a fingerprint of project and agent, and the file holds the time. No other text. |
| `settings.json` | Your settings, and the feedback you dismissed. |
| `settings.damaged.json` | Only there if the settings once held a mistake: a copy from before the app replaced them. |
| `desktop` | The files of the desktop app's window. |
| `addon` | A copy of the plugin with the terminal app inside, about 250 KB. The desktop app and VS Code put it there by themselves, the terminal app when you type `subherd addon`. A newer one is never replaced by an older one. |
| `open` | Small scripts with which `/subherd:open` starts the terminal app. |

For a moment there can also be files that end in `.lock` or `.tmp`. If an app was ended by force, one can stay behind. You can delete it once all versions are closed.

VS Code itself remembers which view and which run were open in the dashboard's tab.

**On a Mac, macOS keeps two more things for the desktop app,** outside that folder: a small file with preferences, `~/Library/Preferences/io.github.pizzidje.subherd.plist`, and caches of its graphics system, Metal, about 2 MB, in its own folder for temporary files. We searched these caches for texts from made-up logs and found none. [How to remove both](install.md#4-what-is-still-there).

**How long it stays:** until you delete it. Only files in `notes` that are older than 30 days go by themselves, the next time an agent gets a note. A summary stays also when Claude Code has deleted the log it was made from. [How to remove everything](install.md#remove-everything) says what to do first.

Subherd refuses to start if its folder would be Claude Code's own, inside it or around it, or if a folder of the table is a link to such a place.

## Who can see it

On a Mac and on Linux, Subherd makes the folder so that only your user can open it. If `SUBHERD_HOME` names a folder that was already there, that folder keeps its permissions: others may then see which files are in it. The summaries, ratings, notes and settings stay closed to them also there. On Windows the folder has the same protection as the rest of your user folder. On every system an administrator can still read it, and so can every program that you run yourself, as with all your files. If your home folder is backed up or synchronised, this folder is too.

In a remote window of VS Code, or over SSH, the folder is on the other computer.

## What the plugin says to your agents

Without the plugin, Subherd only watches. With it, each subagent gets a few fixed sentences from Subherd: how to write down its steps, that a note may come, the note itself when a call keeps failing, and in some later runs a reminder. You can read all of them word for word: [the one about the steps](how-it-works.md#what-every-subagent-is-told) and [the others](how-it-works.md#help-for-an-agent-in-trouble). They are the same for everybody. They hold nothing from a log and nothing about you.

If you switched on that an agent is stopped at its limit, one more sentence comes when that happens. It says that your limit stopped the agent, with the two numbers: what it used, and the limit. [Word for word](how-it-works.md#a-token-limit).

These sentences and the agent's answers are part of the conversation between your Claude Code and Claude, like everything else there. Your agreement with Anthropic, or with the provider you use, applies.

**The lesson** that an agent writes stands in Claude Code's own log. Subherd copies it into the summary of that run and shows it to you as the agent's words, because it may repeat text that the agent read. It never gives it to another run. In some sessions the line also ends up in the agent's report, and then your main session reads it with the rest of the report.

**To switch the help off,** untick "Help agents while they work" in the settings of the desktop app or VS Code, or type `subherd notes off` in a terminal. Then there is no announcement, no note and no reminder, and nothing new in `notes`. To stop the sentences about the steps too, [remove the plugin](install.md#1-the-plugin).

## What it never does

- **Use the network.** The desktop app blocks every request. No version sends anything, has accounts, counts what you do or looks for updates.
- **Ask for a login or an API key.**
- **Start Claude Code.**
- **Start an agent, or change its file.** Only the plugin says something to an agent, and only those sentences.
- **Stop an agent without being told to.** The plugin does it only when you switched it on and set a limit, and only to a subagent that is over it.
- **Use VS Code's telemetry.**

The plugin says nothing in your main session, unless you type `/subherd:open`.

## What others learn when you download it

This is not in Subherd's hands. When you get it from GitHub, npm, the VS Code Marketplace or Open VSX, that service sees your internet address and what you fetched, as with every download. The same goes when VS Code, npm or Claude Code looks there for a newer version. Their own privacy rules apply. They count downloads, and those counts can be seen by the project or by everybody.

An issue on GitHub is public and carries the name of your account. Don't paste logs into it.
