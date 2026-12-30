# Reporting a weakness

If you found a way in which Subherd could harm the people who use it, please report it in private, so that it can be fixed before others learn of it.

1. Open [the Security page of the repository](https://github.com/pizzidje/subherd/security).
2. Choose **Report a vulnerability**. You need a GitHub account.
3. Say which version and system you use, and what somebody could do.

Only you and the maintainer of Subherd can read the report there. Please don't open a public issue for it.

**Logs contain your prompts and code. Don't paste them,** not even here. An example with made-up text is better.

Subherd is made by one person in their free time. There is no fixed time for an answer and no reward.

## Which versions

Fixes go into the newest version only.

## What counts

Above all, everything that breaks a promise on [the privacy page](docs/privacy.md):

- text in a log or a project that makes Subherd run something, or show it as anything but plain text
- a way to make Subherd write, move or delete outside its own folder
- a network request
- text from a log, or a lesson that an agent wrote, that the plugin puts into what it says to an agent
- a note of the plugin in the main session, or although the help is switched off
- a way for another user of the computer to read Subherd's folder

A weakness in Claude Code itself belongs to Anthropic, not here.
