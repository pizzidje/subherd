# The VS Code extension

Shows what your Claude Code subagents are doing, live, in the side bar and in a tab beside your code. It shows the agents of all your projects, not only of the folder that is open.

[How to install it](install.md#the-vs-code-extension), and [how to remove it](install.md#remove-everything). You need VS Code 1.101 or later.

![VS Code with the Subagents list in the side bar beside the dashboard, showing five made-up agents at work](pictures/vscode.png)

## The list

Click the **Subagents** icon in the activity bar. The list shows the agents that are running, and the finished ones in a closed group. With several projects, each has a group of its own. The number on the icon is how many of them are running.

Click an agent to open its details in the dashboard tab. With the keyboard, use the arrows and Enter.

## The dashboard tab

Open it with the button above the list, or run **Subherd: Open Dashboard** from the Command Palette. It has [the same screens as the desktop app](desktop.md#what-is-in-the-window). There is one tab per window. It stays black in every colour theme.

With the keyboard, Ctrl+0 (Cmd+0 on a Mac) takes you from the tab to the side bar, and Ctrl+1 (Cmd+1) back to the first group of tabs. F6, which goes through the parts of the window elsewhere in VS Code, does nothing while a tab like this one has the focus. That is so for every tab that an extension draws.

## When it runs

The extension reads your logs while the list or the tab is in sight, and stops a minute after both are out of sight. If the tab was in front when you closed VS Code, it comes back with the window and starts reading right away. A tab behind another one starts once you look at it. In the side bar, VS Code shows the Explorer again after you closed it, so click **Subagents** to see the list. A list that you moved to the secondary side bar or the panel does come back, and starts reading if it is in sight, as the list does when you only reload the window. If neither is in sight, nothing starts.

A window that is connected to another computer can also go away without a word, for example when the browser is quit or the network breaks. VS Code then keeps its extensions running there for up to three hours. So the extension asks such a window for a sign every 20 seconds, and stops reading when none comes for 60 to 80 seconds. When the same window is connected again, it goes on by itself with fresh numbers.

If you run **Developer: Restart Extension Host**, an open tab soon says that VS Code's extensions stopped answering, and its numbers stand still. Run **Subherd: Open Dashboard** and it works again. An open list comes back by itself.

## Percentages and help for agents

Both need the checklist add-on, which is the [plugin for Claude Code](install.md#the-plugin) and costs some tokens. Until it is installed or your agents write checklists, the tab shows the commands that install it, with a button to copy them. The extension never runs them itself. If it couldn't copy the add-on into its data folder, the tab says why instead.

The help is a short note for an agent whose call keeps failing. It needs Node 22.12 or later, on the computer where Claude Code runs. Without it there are percentages, but no notes. [How it works](how-it-works.md#help-for-an-agent-in-trouble) says what the agent is told, and [what the add-on costs](how-it-works.md#what-the-plugin-costs). To switch the help off, untick "Help agents while they work" in the dashboard's settings. The extension itself never starts Claude Code and uses no tokens.

The add-on can also stop an agent [at a token limit](how-it-works.md#a-token-limit), if you switch that on in the dashboard's settings.

Uninstalling the extension doesn't remove the add-on. [How to remove everything](install.md#remove-everything) has the commands.

## What it reads and stores

[The privacy page](privacy.md) has the lists. The extension reads the same places as the other versions and shares their data folder. VS Code itself remembers which view and which run were open in the tab, so that it can come back. The extension sends nothing through VS Code's own telemetry.

## Several versions at once

You can keep VS Code, the desktop app and the terminal app open together. [The desktop app's page](desktop.md#several-versions-at-once) says how they share what you change.

## On another computer

In a remote window (SSH, a container or WSL), install the extension there too. It is made to run on the remote computer: it reads the logs of that computer and has its own settings, ratings and history there. Nothing is shared with the computer in front of you.

This was tried once with VS Code's server for the browser, on a single computer. **A real second computer, SSH, containers and WSL have not been tried yet.**

## Known limits

- Nobody has used it by hand on Windows or Linux yet. [accuracy.md](accuracy.md#not-proven-yet) says what else is not proven.
