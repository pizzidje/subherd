# Subherd

Subherd shows live what your Claude Code subagents are doing: which ones are at work, what each is doing now, how long it has run and how many tokens it has used. It reads the logs that Claude Code already writes on your computer, and sends nothing anywhere.

Subherd is unofficial. It is not made or endorsed by Anthropic. Claude and Claude Code are Anthropic's names.

![The desktop app with six made-up agents at work, each on a card with what it is doing now, a percentage if it wrote down its steps, its tokens and its time, and three finished runs below](docs/pictures/desktop.png)

## Which one to take

There are three versions of the dashboard, and a plugin for Claude Code that adds percentages and helps agents in trouble. Take one or several: the three versions share their history and settings.

| | What it is | How to install it |
|---|---|---|
| **Desktop app** | A window with everything: agents, details, feedback, history and settings. For Mac, Windows and Linux. | [Download the installer](docs/install.md#the-desktop-app) |
| **VS Code extension** | The same screens in a tab beside your code, and a list in the side bar. | Search for **Subherd** in the Extensions view, or [see here](docs/install.md#the-vs-code-extension) |
| **Terminal app** | A smaller version in a terminal window. Made to work over SSH too. | `npx subherd`, or `npm install -g subherd` |
| **Plugin** (the "add-on" in the apps) | Asks subagents to write down their steps, so the dashboard can show a percentage. Gives an agent a short note when a call keeps failing. Costs some tokens. | [Two commands](docs/install.md#the-plugin) |

[docs/install.md](docs/install.md) has the steps for each system, the warnings you will see, how to check a download, and how to remove everything. `npm install -g subherd` installs the newest version. As long as there is no finished one, that is the newest early version.

## What costs Claude tokens

Watching costs nothing. The three versions of the dashboard only read what Claude Code wrote. They never start Claude Code, make no network requests and need no API key.

Only the plugin uses Claude tokens, in every project, once you have installed it:

- **In every run of a subagent:** the plugin adds about 250 tokens of its own sentences to the start of the subagent's conversation. Claude reads the whole conversation again each time the subagent calls it, which is about once per tool call. So a run with 50 calls uses about 12,500 to 17,500 tokens more, including the steps that the subagent writes. Text that Claude reads again usually costs much less than new text. [The calculation](docs/how-it-works.md#what-the-plugin-costs) says more.
- **When a call keeps failing:** a note and the agent's answer, together about 250 tokens. They too are read again at each later call of that run.
- **When you type `/subherd:open`:** one more turn of the session you type it in. This command of the plugin opens the terminal app from Claude Code. Claude then repeats one sentence, and for that it reads the whole conversation again. In a long session that can be many tokens. Most of them come from the cache, unless you paused for long: then they cost more. Claude can't call it by itself. `npx subherd` in a terminal does the same for nothing.

Only the note was measured well enough to use, in a small test with Claude Haiku 5.5: about 150 tokens. The rest is calculated from the length of the texts. Other models may count differently.

**Who pays:** the plugin works inside your own Claude Code. What it uses counts toward your subscription's limits, or is billed to the API key that you set up in Claude Code. Subherd has no login and asks for no API key.

### Help for an agent in trouble

Once the plugin is installed, it does this by itself in every new session. It needs [Node](https://nodejs.org) 22.12 or later for that. Without Node you still get percentages, but no agent gets a note, and nothing tells you so.

When the same call of a subagent has failed three times, the plugin gives the agent a short note. The agent may then write one line, the lesson: what would have prevented it. The dashboard shows you that line as what the agent wrote. It may repeat text that the agent read, so check it before you act on it. A later run of the same agent in that project can start with a reminder of one sentence.

The note and the reminder are [fixed sentences](docs/how-it-works.md#help-for-an-agent-in-trouble). Only subagents get them, never your main session.

- **To switch this help off:** untick "Help agents while they work" in the settings of the desktop app or VS Code, or type `npx subherd notes off` in a terminal. The percentages stay.
- **To stop everything that costs tokens:** [remove the plugin](docs/install.md#1-the-plugin). Then there is no percentage while an agent works, and no help for agents. Everything else stays.

### A token limit

The desktop app and VS Code ask you once how many tokens one agent may use. An agent that passes that limit gets a warning on its card, and the desktop app shows a notification. If you tick "Stop an agent that passes its limit", the plugin also ends that agent after the step that it is on. Your session and the other agents go on. This needs Node 22.12 or later. [How it works](docs/how-it-works.md#a-token-limit) says what to expect.

## What nobody has tried yet

This is an early version. It has been used by hand on one Mac only.

- **Windows and Linux:** nobody has used it there by hand. The automatic tests run on GitHub's Windows and Linux machines.
- **A Mac with an Intel chip:** never tried.
- **SSH, containers and WSL:** never tried, neither in VS Code nor in a terminal.
- **Percentages over a long task,** and with agents of your own: [how it works](docs/how-it-works.md#how-well-agents-keep-the-list) says what was tried.
- **The stop at a token limit:** tried with Claude Code on a Mac, not yet on Windows or Linux.
- **The help for agents:** only tried in [two small tests](docs/how-it-works.md#how-well-the-help-works) with made-up tasks, never in real work.

If something doesn't work, please [open an issue](https://github.com/pizzidje/subherd/issues). Don't paste logs: they contain your prompts and code.

## Your data

- Subherd reads Claude Code's logs and your agent files. It never changes, moves or deletes anything there.
- It makes no network requests. There are no accounts, no tracking and no look for updates.
- It keeps short summaries, your ratings and your settings in `~/.subherd`. A summary holds the title of the run and the path of the project, but no prompts, commands or results. After a run with trouble it also holds the lesson that the agent wrote. That line can name a file or a command.

[docs/privacy.md](docs/privacy.md) lists every file.

## What the numbers mean

A percentage counts finished steps, not time. Tokens are "at least", because Claude Code doesn't log every request. [docs/how-it-works.md](docs/how-it-works.md) explains both.

## More

- The versions in detail: [desktop app](docs/desktop.md), [VS Code extension](docs/vscode.md), [terminal app](docs/terminal.md), [plugin](packages/addon/README.md)
- [How accurate the numbers are, and how fast it is](docs/accuracy.md)
- [Changes](CHANGELOG.md), [how to help](CONTRIBUTING.md), [how to report a weakness](SECURITY.md)
- [MIT licence](LICENSE), and [the work of others in it](THIRD-PARTY.md)
