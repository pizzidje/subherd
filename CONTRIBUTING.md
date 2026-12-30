# Helping with Subherd

Thank you. For a fault, [open an issue](https://github.com/pizzidje/subherd/issues); the form asks for what is needed. For a weakness that could harm people, see [SECURITY.md](SECURITY.md). For a larger change, open an issue first, so that nobody works for nothing.

Send pull requests to the branch `next`, not to `main`, which GitHub offers first. `main` only holds what is released, because Claude Code installs the plugin from there. If yours goes to `main`, edit it, change its base to `next`, then close and reopen it.

Your commits show your e-mail address to everybody, for good. If you don't want that, let GitHub hide it before you commit: in the settings of your account, under **Emails**. The tests warn about it, and accept both.

**Logs contain your prompts and code. Don't paste them,** not into an issue, a test or a picture.

## Rules that protect people

People let Subherd read everything they told Claude. These rules are why they can. A change that breaks one can't go in.

1. **Never write to Claude Code's folder.** Only read there. Nothing in it is changed, moved or deleted. Subherd's own files go into its data folder.
2. **No network.** No requests, no telemetry, no accounts, no look for updates.
3. **Text from a log is only ever plain text.** It can come from a web page or a stranger's file. Never treat it as HTML, Markdown or a command. `dangerouslySetInnerHTML` and VS Code's `MarkdownString` are not used.
4. **Test data is made up.** No line of a real log goes into a test, a picture or a page, also not with names replaced.
5. **No test starts the real `claude`.** It would cost somebody tokens. Tests use a stand-in: `packages/host/test/fake-command.ts`.
6. **The app never starts Claude Code.** Only the plugin uses tokens. It says fixed sentences to subagents, all of them in `packages/engine/src/note-text.ts` and `packages/addon/hooks/checklist.json`. Nothing from a log ever gets into them, the main session gets none unless somebody types `/subherd:open`, and whoever switches the help off gets no notes.
7. **Numbers are honest.** What isn't known is left out or called "at least". No percentage is made up.

## Set it up

You need Node 22.12 or later and git.

    git clone https://github.com/pizzidje/subherd
    cd subherd
    npm install

| Command | What it does |
|---|---|
| `npm run app` | Builds and starts the desktop app |
| `npm run terminal` | Builds and starts the terminal app. Options go behind two dashes: `npm run terminal -- --still` |
| `npm run preview` | Shows the screens with made-up agents in your browser |
| `npm run preview:terminal` | Shows the terminal cards with made-up agents |
| `npm run preview:vscode` | Opens VS Code with made-up agents and a stand-in for Claude Code |

The first two show your own agents and use your own `~/.subherd`. To keep that folder out of it, set `SUBHERD_HOME` to another one. The previews touch neither.

## Test it

    npm run typecheck
    npm test
    npm run test:vscode

The last one tests the packed extension in the VS Code that is installed on your computer, with folders of its own. `VSCODE_APP` in front of the command names another program of VS Code. All tests run on Mac, Windows and Linux when you open a pull request, so they can't use `/bin/sh` directly, and look at file permissions only with `expectMode`.

On a Mac the windows of the tests open unseen, so you can go on working. `TEST_WINDOWS=show` before the command shows them, to look at a failure. The test "a hidden window gets nothing, and catches up when shown" fails while the screen is locked.

Every test gets made-up home folders from `packages/engine/test/made-up-home.ts`. If you start a program in a test, give it those too. A failing test is explained and fixed, not made less strict.

`npm run trial` is not a test: it starts ten real Claude Code sessions on your account, which use your tokens.

## Where things are

| Folder | What is in it |
|---|---|
| `packages/engine` | Reads the logs and works out what to show |
| `packages/ui` | The screens of the desktop app and of VS Code |
| `packages/host` | What the versions share outside the screens: the add-on, the messages between the screens and the engine, opening a terminal |
| `packages/desktop`, `packages/vscode`, `packages/terminal` | The three versions |
| `packages/addon` | The plugin for Claude Code, called the add-on in the apps |

## Make the packages

| Command | What it makes |
|---|---|
| `npm run package:desktop` | The installer for the system you are on, in `packages/desktop/release` |
| `npm run package:vscode` | The `.vsix` file in `packages/vscode`. To install it, run **Extensions: Install from VSIX...** in VS Code. |
| `npm run package:terminal` | The package for npm |
| `npm run package:plugin` | The finished plugin in `dist/plugin` |

For the installer, electron-builder downloads its own tools from GitHub. A Mac makes one for each kind of processor; `npm run package:desktop -- --arm64` or `-- --x64` makes only one, and `-- --download` lets it fetch the Electron that your computer doesn't have. Without a certificate, a Mac app gets a signature that names nobody. Signed ones are made on GitHub: [the maintainer's page](docs/releasing.md) has that.

`node scripts/check-package.mjs` with the path of a packed app looks for things that don't belong there. `node scripts/try-installed.mjs` with the path of an installed program starts it with made-up agents and tries what people do with it. If you start a packed app by hand on a Mac, it leaves a file with its settings in your own `~/Library/Preferences`, even when its data and its home folder are elsewhere.

`npm run addon -- install` builds the add-on and installs it into your own Claude Code, after asking. `npm run addon -- status` says whether it is there, and `npm run addon -- remove` removes it. Do that before you delete the project folder.

## Measure the speed

One at a time, on a computer with little else to do. All of them use made-up agents.

    npm run measure-speed
    npm run measure-app
    npm run measure-vscode
    npm run measure-terminal

They measure the part that reads the logs alone, and then each version. `SECONDS`, `AGENTS` (how many) and `EVERY` (the milliseconds between two lines of an agent) in front of a command change the load; `measure-app` only knows `SECONDS`. `measure-app` and `measure-vscode` open a window that has to stay visible. `measure-vscode` works on a Mac only, `measure-terminal` on Mac and Linux.

## Words and looks

Texts are for people who know a terminal a little: short sentences and no jargon. Colours are flat, without gradients or glows. An answer to "is it still working?" must not depend on colour alone.

By sending a change you agree that it is published under the [MIT licence](LICENSE).
