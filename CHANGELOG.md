# Changes

## 1.0.0-beta.3

- **Settings are easy to find:** every button in the bar on the left has its name, and the menu of the desktop app has the settings.
- **A question about the token limit,** once, above the agents. Before, you had to find it in the settings.
- **Notifications** from the desktop app when an agent passes its limit or uses three times its usual tokens. They can be switched off.
- **A stop at the limit:** with the newest plugin, an agent that passes your limit can be ended. It is off until you switch it on.

## 1.0.0-beta.2

The first public version. It is an early one: used by hand on one Mac only.

- **Three versions:** a desktop app for Mac, Windows and Linux, an extension for VS Code, and a terminal app through npm. They share their history, ratings and settings.
- **Live cards** for every Claude Code subagent at work, in all your projects: what it is doing, how long it has run, its tokens, and a small drawn character of its own.
- **Warnings** when an agent has been quiet for a while, or when one step takes very long and may be waiting for you.
- **Details of a run:** its steps, live what it does in the one that it is on and with which tool, its task, its tokens over time, the files it changed, and its result.
- **Real percentages** with a plugin for Claude Code, which asks subagents to write down their steps. It costs some tokens in every run of a subagent.
- **Help for an agent in trouble,** from the same plugin: when a call keeps failing, the agent gets a short note and may write one line about what would have prevented it. The dashboard shows that line as a suggestion. It uses some more tokens and can be switched off.
- **`/subherd:open`,** a command of the plugin that opens the dashboard in a terminal window.
- **Feedback** about agents that struggle: commands that keep failing, files read again and again, unusual token use.
- **Ratings:** a thumb up or down for a finished run.
- **History** of past runs, also when Claude Code has deleted their logs.
- **Tokens, not money:** the app shows how many tokens were used, and never a price.
- **No network, no accounts, no tracking.** The app never starts Claude Code, and only reads its files.
