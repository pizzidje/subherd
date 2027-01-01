# The desktop app

A window that shows what your Claude Code subagents are doing, live. The same dashboard also comes as an [extension for VS Code](vscode.md), and a smaller one as an [app for the terminal](terminal.md).

[How to install it](install.md#the-desktop-app), and [how to remove it](install.md#remove-everything). It needs nothing but Claude Code on the same computer. Quit it like any other app.

## What is in the window

- **Agents:** a card for each subagent at work, grouped by project, and below them the runs that have finished in the sessions with an agent at work, or else in the last one ([exactly](how-it-works.md)). A click on a card opens the details: its steps, with the one that it is on open and following the agent live (click another one to see what happened in it), the task, all that the agent did, with the tool and the file (of a long run only the newest 200 entries), its tokens, the files it changed and its result. A finished run can get a thumb up or down.
- **Mascots:** the small drawn characters, one for each agent. You can choose another animal or colour.
- **Feedback** about agents that struggle. [How it works](how-it-works.md#where-the-feedback-comes-from) says where it comes from. After a run with trouble it can also hold a line that the agent wrote itself. You can dismiss each entry.
- **History:** all past runs that Subherd has seen in the logs.
- **Settings:** a [token limit](how-it-works.md#a-token-limit) for one run, what happens when an agent passes it, built-in agents that you want to hide, the help for agents, and the commands that remove the plugin. The button is in the bar on the left, and the menu has it too: **Subherd > Settings…** on a Mac (Command and comma), **File > Settings** elsewhere (Ctrl and comma). There, press Alt to see the menu.

The first time, a question above the agents asks for that limit. "No limit" is an answer too, and you can change it in Settings at any time.

**Notifications:** when an agent passes its limit, or uses three times the tokens that it normally uses, your computer shows a notification, once for each. It holds the agent's name and the numbers, nothing of its task. A click opens that run. There is none while the window of Subherd is in front, and none when the app is closed. Your computer may ask first whether Subherd may show them. To switch them off, untick "Show a notification" in Settings.

[How it works](how-it-works.md) explains the words on the cards and the numbers.

## Percentages and help for agents

Both need the checklist add-on, which is the [plugin for Claude Code](install.md#the-plugin) and costs some tokens. Until it is installed or your agents write checklists, the app shows the commands that install it, with a button to copy them. The app never runs them itself. If it couldn't copy the add-on into its data folder, it says why instead, and tries again when you come back to the window.

Once the add-on is installed, no version of the app offers it again, even if it is switched off.

With the add-on, an agent whose call keeps failing gets a short note, and may write a line about what would have prevented it. The details of the run show both. This needs Node 22.12 or later. Without it there are percentages, but no notes. To switch this off, untick "Help agents while they work" in Settings. That does the same as `subherd notes off` in a terminal, for all versions on this computer. [How it works](how-it-works.md#help-for-an-agent-in-trouble) says more.

The app itself never starts Claude Code and uses no tokens. [How it works](how-it-works.md#what-the-plugin-costs) says what the add-on costs.

## Several versions at once

You can keep the desktop app, VS Code and the terminal app open together. A change in one shows in the others within about two seconds. Every open version reads the logs by itself, and every VS Code window counts as one, so each uses some processor time. Close what you don't need.

If one of them was ended by force while it was saving, the others can say "Could not save that change" for about ten seconds. Then it works again.

## On another computer

The desktop app shows only the agents of the computer it runs on. For another computer, use the [terminal app](terminal.md#on-another-computer) or [VS Code](vscode.md#on-another-computer) there.
