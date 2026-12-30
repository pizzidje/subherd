# The terminal app

Shows what your Claude Code subagents are doing, live, in any terminal window. It is the small version: agents, their details and the feedback about them.

## Start it

You need Node 22.12 or later. To try it without installing:

    npx subherd

[How to install it](install.md#the-terminal-app), and [how to remove it](install.md#remove-everything).

`q` or Ctrl+C ends it. Your terminal then looks as it did before. If something ended the app by force and the terminal behaves oddly, type `reset` and press Enter.

![The terminal app with six made-up agents as cards, each with its mascot, a bar with a percentage if it wrote down its steps, its status, tokens and time, and two finished runs below](pictures/terminal.png)

Options go behind the name, for example `subherd --still`:

| Option | What it does |
|---|---|
| `--still` | Mascots don't move. |
| `--no-mouse` | Leaves clicks and the wheel to the terminal, so you can mark text as usual. |
| `--plain` | Prints the agents of the sessions with activity in the last 24 hours, up to 15 per project, and ends. Good for screen readers and scripts. |
| `--version` | Says which version this is. |
| `--help` | Shows the options and keys. |

Two more words can stand there instead of an option: `subherd addon` is for the [add-on that gives percentages](#percentages), and `subherd notes` for the [help for agents](#help-for-agents).

The app also prints the plain list by itself when its output goes to a file or another program. When a run has several rounds, its calls, tokens and time are those of the current one, as on the cards.

## What you see

The live view shows the agents that are still at work. "Finished" holds those that have ended in the sessions with an agent at work, or else in the last one. The details of an agent show the step that it is on, with its latest calls under it, live. [How it works](how-it-works.md) explains the words on the cards and the numbers.

## Keys

| Key | What it does |
|---|---|
| Arrows | Move between agents, or scroll in the details |
| Page Up, Page Down | Move by a page |
| Home, End | Go to the first or the last |
| Enter | Open an agent, a list of finished runs, or the evidence for a piece of feedback |
| Esc | Go back |
| `f` | Go to the feedback and back |
| `u`, `d` | Rate a finished run as good or poor. The same key again takes it back. |
| `x`, `z` | Dismiss a piece of feedback, and undo that |
| `o` | Hide the offer to show percentages |
| `q`, Ctrl+C | Quit |

The bottom line shows the keys that do something at the moment.

## Mouse

On Mac and Linux you can click an agent, a list of finished runs, a piece of feedback, or a key named in the bottom line. The wheel moves up and down. On Windows the app doesn't use the mouse.

While the app uses the mouse, marking text needs an extra key or a setting:

- **Apple's Terminal:** hold Fn, or switch off View > Allow Mouse Reporting.
- **Many other terminals:** hold Shift.
- **The terminal in VS Code on a Mac:** start the app with `--no-mouse`.

`--no-mouse` works everywhere.

## How much fits

- The window needs at least 40 columns and 12 lines.
- At 80 x 24 there is room for up to four cards with mascots. When the cards don't all fit, every agent becomes one line without a mascot. In a larger window more cards fit.
- From 120 columns the feedback stands beside the cards.

## Percentages

They need the checklist add-on, which is the [plugin for Claude Code](install.md#the-plugin) and costs some tokens. This prepares a copy of it and prints the command that installs it:

    subherd addon

The app never runs that command itself. Once the add-on is installed, `subherd addon` says how to update it. If it is there for some projects only, it says how to install it for all and how to remove it from those. Without the add-on there is no percentage while an agent works, and no help for agents. The app shows everything else.

    subherd addon --remove

prints the command that removes it. Do that before you delete the app's data folder.

The add-on also adds `/subherd:open` to Claude Code, which opens this app in a window of its own. [The plugin's page](../packages/addon/README.md) says when not to use it.

## Help for agents

With the add-on, an agent whose call keeps failing gets a short note, and may write a line about what would have prevented it. The app shows that line in the feedback and in the details of the run. [How it works](how-it-works.md#help-for-an-agent-in-trouble) says what the agent is told, and [what it costs](how-it-works.md#what-the-plugin-costs).

| Command | What it does |
|---|---|
| `subherd notes` | Says whether the help is on. |
| `subherd notes off` | Switches it off, for all versions on this computer. |
| `subherd notes on` | Switches it on again. |

## What it reads and stores

[The privacy page](privacy.md) has the lists. The terminal app reads the same places as the other versions and shares their data folder. It uses the settings you made in the desktop app or VS Code: token limits, hidden built-in agents and chosen mascots.

The app itself never starts Claude Code and uses no tokens. Only the add-on does.

## Several versions at once

You can keep this app, the desktop app and VS Code open together. [The desktop app's page](desktop.md#several-versions-at-once) says how they share what you change.

## On another computer

Over SSH, start the app on the computer where Claude Code runs. It shows the agents of that computer and has its own settings, ratings and history there. Nothing is shared with the computer in front of you. **This has not been tried yet.**

## What it leaves out

These are in the desktop app and in VS Code:

- the history of all past runs
- the settings, except for the help for agents
- the scores and lessons of an improvement agent (a subagent of your own that scores the others)

## Known limits

- Some vowel signs of Hindi, Bengali, Tamil and similar scripts are left out, because terminals don't agree on their width. Two names can therefore look the same.
- Newer emoji show as □.
- In a terminal that is set to show "ambiguous" characters wide, borders and gauges are out of place. Switch that setting off.
- It has been used by hand only on a Mac. [accuracy.md](accuracy.md#not-proven-yet) says what else is not proven.
