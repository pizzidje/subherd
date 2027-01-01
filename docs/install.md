# Install, check and remove

You need Claude Code on the computer whose subagents you want to see. Take one version or several.

- [The desktop app](#the-desktop-app)
- [Check a download](#check-a-download)
- [The VS Code extension](#the-vs-code-extension)
- [The terminal app](#the-terminal-app)
- [The plugin](#the-plugin)
- [Update](#update)
- [Remove everything](#remove-everything)

## The desktop app

Get the file for your system from [the releases page](https://github.com/pizzidje/subherd/releases). In the names below, `VERSION` stands for the number of the version.

| Your computer | File |
|---|---|
| Mac with an Apple chip | `Subherd-VERSION-mac-arm64.dmg` |
| Mac with an Intel chip | `Subherd-VERSION-mac-x64.dmg` |
| Windows, 64-bit | `Subherd-VERSION-windows-x64.exe` |
| Linux with `.deb` packages, such as Debian and Ubuntu, 64-bit Intel or AMD | `Subherd-VERSION-linux-amd64.deb` |

### On a Mac

You need macOS 13 or later. **About This Mac** in the Apple menu says which chip you have.

1. Open the `.dmg` file and drag Subherd into Applications.
2. Eject the disk image, and open Subherd from Applications.

macOS checks the signature by itself. If you also want to compare the file with the published one, [check the download](#check-a-download) before you open it.

**The question you will see:** the first time, macOS asks whether you want to open an app that came from the internet. It does that for every app from outside the App Store. The app is signed by its developer and was checked by Apple, so you can choose to open it. If macOS says instead that it can't check the app, or that it is damaged, don't open it: delete the file and get it again from the releases page.

### On Windows

1. **Check the download. This file isn't signed,** so Windows can't tell you whether it is the right one. [Check a download](#check-a-download) has the commands. Make both checks: the sum, and where the file was built.
2. If both were right, open the `.exe` file.
3. The installer asks nothing. It installs Subherd for your user only, needs no administrator, and then starts it.

**The warning you will see:** Windows SmartScreen will probably say that it doesn't know this app, and stop it. The reason is that the installer isn't signed: a certificate for Windows costs money every year, and this project has none. SmartScreen also warns about every new file that few people have downloaded.

If both checks of the download were right, choose **More info** and then **Run anyway**. If there is no such choice, the computer's administrator doesn't allow unknown apps, or Windows' Smart App Control is on, which blocks unsigned apps. Don't switch off a protection for Subherd: use the [terminal app](#the-terminal-app) or the [VS Code extension](#the-vs-code-extension) instead.

### On Linux

1. **Check the download. This file isn't signed,** so your system can't tell you whether it is the right one. [Check a download](#check-a-download) has the commands. Make both checks: the sum, and where the file was built.
2. If both were right, type this in the folder with the file:

       sudo apt install ./Subherd-VERSION-linux-amd64.deb

3. Start Subherd from your list of apps, or with the command `subherd-desktop`.

## Check a download

The first check tells you that the file fits the list of its release, so nothing was lost or changed on the way. The second one, below, is about where it comes from. Every release has a file `SHA256SUMS` with a check number for each installer. Put it in the same folder as the installer, and open a terminal there.

**On a Mac:**

    shasum -a 256 -c --ignore-missing SHA256SUMS

**On Linux:**

    sha256sum -c --ignore-missing SHA256SUMS

Both print the name of your file and `OK` if it is right.

**On Windows,** in PowerShell:

    (Get-FileHash .\Subherd-VERSION-windows-x64.exe).Hash -eq (Select-String windows-x64 .\SHA256SUMS).Line.Split(' ')[0]

It is one line. It answers `True` if the file is right.

**If you see anything else:** don't open the file.

- **`no file was verified` without `FAILED`, or `No such file`, or a red message on Windows, also with `False` below it:** the check didn't find a file. Both files must be in the folder where the terminal is, with the names they have on the releases page. A browser renames a file when there is one of that name already, for example to `Subherd-VERSION-mac-arm64 (1).dmg`. Delete the old one and the new one, and download it again.
- **`FAILED`, or only `False` on Windows:** this isn't the file that was published. Often a download was cut off. Delete the file and `SHA256SUMS`, and download both again.
- **If it goes wrong a second time,** leave it, and tell us with [the form](https://github.com/pizzidje/subherd/issues).

**Where it was built:** GitHub also keeps a proof of origin for each file. This check tells you that the file was built on GitHub from the public code of that version. It is the stronger one: whoever could replace an installer, or offer a false one in a copy of the project, could put a fitting `SHA256SUMS` beside it. **Do it for the files for Windows and Linux,** because they aren't signed. You need [GitHub's command line](https://cli.github.com), which may ask you to sign in to GitHub first.

    gh attestation verify Subherd-VERSION-mac-arm64.dmg --repo pizzidje/subherd --source-ref refs/tags/vVERSION

Put the name of your own file there, and the number of its version in both places. If the command ends with an error, don't open the file.

## The VS Code extension

You need VS Code 1.101 or later.

1. Open the Extensions view.
2. Search for **Subherd** and choose the one whose identifier is `subherd.subherd`.
3. Choose Install.

If you have the `code` command, this does the same:

    code --install-extension subherd.subherd

Editors that are built on VS Code often use the store [Open VSX](https://open-vsx.org) instead. The extension is there under the same name.

In a remote window (SSH, a container or WSL), install it there too. [The extension's page](vscode.md#on-another-computer) says why.

## The terminal app

You need [Node](https://nodejs.org) 22.12 or later. To try it without installing:

    npx subherd

The first time, npm asks whether it may fetch the program. Answer `y`.

To install it, and then start it:

    npm install -g subherd
    subherd

`q` ends it. `npm install -g subherd` installs the newest version. As long as there is no finished one, that is the newest early version.

If npm stops with `EACCES`, it may not write into the folder of your system's Node. Don't use `sudo` for this. `npx subherd` works without installing anything. Or install Node with a version manager, which keeps it in your home folder: [npm's own page](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally) says how.

## The plugin

Claude Code doesn't log how far a subagent is. This plugin for Claude Code asks every subagent to write down its steps, and the dashboard makes a percentage of them. The apps call it the **add-on**: it is the same thing. **It costs tokens in every project.** [How it works](how-it-works.md#what-the-plugin-costs) says how many.

It also gives a subagent a short note when a call keeps failing, and asks what would have prevented it. That needs [Node](https://nodejs.org) 22.12 or later, and uses some more tokens when it happens. [How it works](how-it-works.md#help-for-an-agent-in-trouble) has the rules and the exact words. It can also stop a subagent [at a token limit](how-it-works.md#a-token-limit), if you switch that on.

To switch only the notes off, untick "Help agents while they work" in the settings of the desktop app or VS Code, or type `npx subherd notes off` in a terminal.

In a terminal:

    claude plugin marketplace add pizzidje/subherd
    claude plugin install subherd@subherd

Claude Code sessions that are already open need `/reload-plugins` or a restart.

The apps also offer two commands that install it from a copy on your own computer. They never run them. Use whichever you like: both give you the same plugin. To change from the copy of an app to the one from GitHub, first type `claude plugin marketplace remove subherd`, and then the two commands above. Claude Code keeps only one source with that name. On Windows, type the commands of the apps in PowerShell. They also work in the Command Prompt, one line at a time, unless the path of your data folder holds a `$`, a backtick or a curly double quote.

[The plugin's page](../packages/addon/README.md) says what else it adds.

## Update

Subherd never looks for updates, because it doesn't use the network.

- **Desktop app:** the settings show your version and the address of the releases page. Install a newer version over the old one.
- **VS Code extension:** VS Code updates it, as it does your other extensions.
- **Terminal app:** `npm install -g subherd@latest`
- **Plugin:** `claude plugin update subherd@subherd`. If you installed it from the copy of an app, a newer app brings the newer plugin with it.

## Remove everything

Do it in this order. Claude Code may read the plugin from the data folder, so the plugin goes first.

### 1. The plugin

If you installed it, type these two commands in a terminal, on every system:

    claude plugin uninstall subherd@subherd
    claude plugin marketplace remove subherd

This works wherever it was installed from. If you installed it for one project only, type the first command in the folder of that project, with `--scope project` or `--scope local` after it. If your organisation installed it, only your organisation can remove it. `claude plugin list` shows whether it is still there. Sessions that are already open keep it until they restart.

### 2. The apps

- **Mac:** quit Subherd and drag it from Applications to the Trash.
- **Windows:** quit Subherd. In Windows' settings, open the list of installed apps, find Subherd and choose Uninstall.
- **Linux:** quit Subherd, then type `sudo apt remove subherd`.
- **VS Code extension:** find Subherd in the Extensions view and choose Uninstall. Do the same in remote windows where you installed it.
- **Terminal app:** `npm uninstall -g subherd`. If you only used `npx`, npm keeps a copy in its own cache.

### 3. The data folder

Removing an app leaves this folder alone. It holds your history, ratings and settings, and [these other files](privacy.md#what-it-stores). First quit the desktop app and the terminal app, and close or reload every VS Code window: a window that was open keeps the extension running, also after you uninstalled it. Deleting the folder can't be undone.

On a Mac or Linux:

    rm -r ~/.subherd

On Windows, in PowerShell:

    Remove-Item -Recurse "$HOME\.subherd"

If you set `SUBHERD_HOME`, your data is in the folder it names, and not here. Claude Code's own folder, `~/.claude`, belongs to Claude Code. Don't delete it for this.

If you only want to start afresh, know that runs whose logs Claude Code still has come back. Ratings and settings don't.

### 4. What is still there

- **Mac:** macOS keeps a small file for the desktop app, `~/Library/Preferences/io.github.pizzidje.subherd.plist`. A few seconds after you quit Subherd, this removes it:

      defaults delete io.github.pizzidje.subherd

  It also keeps caches of its graphics system, Metal, about 2 MB, in its own folder for temporary files. This removes them:

      rm -r "$(getconf DARWIN_USER_CACHE_DIR)io.github.pizzidje.subherd" "$(getconf DARWIN_USER_CACHE_DIR)io.github.pizzidje.subherd.helper"

- **VS Code** remembers which view of the dashboard was open.
- **Windows and Linux:** nobody has looked yet what the system itself keeps.
- **Claude Code** keeps its own logs. If you installed the plugin from GitHub, it also keeps its copy of it for a while, in `plugins/cache/subherd` in its own folder. It no longer uses that copy, and deletes it after 14 days or more, but only while you have another plugin. If this was your last one, the copy stays until you install another.
