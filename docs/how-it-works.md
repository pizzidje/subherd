# How it works

This page says how Subherd knows what it shows, and how far you can trust it.

## Where it comes from

Claude Code writes a log of every session into its own folder on your computer, and one for each subagent. Subherd reads these logs, your agent files and [two small files more](privacy.md#what-it-reads). The app isn't connected to Claude Code and asks it nothing. So it can show an agent only when Claude Code has written something about it, and the app itself can't stop or change one.

The [plugin](install.md#the-plugin) is different. It runs inside Claude Code and does say something to your subagents: it asks them to [write down their steps](#what-the-percentage-means), it [helps an agent in trouble](#help-for-an-agent-in-trouble), and it can [stop an agent at your limit](#a-token-limit).

The app looks for changes twice a second. A new step is usually on the screen within about half a second. If your system doesn't report a change, it can take up to two seconds.

Claude Code can change its logs with any update. Some things here could then be missing or wrong until Subherd follows.

## What the words on a card mean

| Word | When |
|---|---|
| **Working** | Something new in the last 2 minutes, or a tool call that has been running for less than 5. |
| **Quiet** | Nothing new for 2 minutes. It may be thinking, or waiting for you. |
| **Long step** | One tool call has been running for 5 minutes or more. It may be a slow command, or a question that waits for your answer in Claude Code. |
| **Finished** | Claude Code marked it as finished, or the agent handed over its result. |
| **Failed** | It ended with an error of the API. |
| **Stopped** | You stopped it, or the whole chat that it belongs to. |
| **Ended** | Nothing new for an hour, or for three hours in the middle of a tool call. Nobody wrote down how it ended. |

"Failed" doesn't judge the work. An agent that finishes with a poor result is "Finished".

When you or Claude send a finished agent another request, that is a new **round**. The card then shows the time, the tokens and the percentage of this round. The details of the run show the tokens of the whole run.

"Finished" holds the runs that have ended in the Claude Code sessions with an agent at work now, the newest 12 per project. When no agent is at work, it holds those of the session in which one ended last, until that session has been quiet for 12 hours. All others are in the history of the desktop app and VS Code. An agent that finishes while you watch first says "100% complete" in its place for two seconds.

## What an agent is doing in a step

An agent with a list of steps shows it in its details. The step that it is on is open and moves along with the agent: what it says, what it does, how long each call has been running, and the technical side, such as the tool, the file and how many lines it changed. Click another step to see what happened in that one. The terminal app shows this for the current step only, without the running time.

All of it comes from Claude Code's log, about once a second. It is not a new question to the agent, so it uses no tokens. Of a command you see what the agent says it is for and the program, such as `npm`. The rest of it is left out, because it can hold passwords or keys.

## What the percentage means

Claude Code doesn't log how far a subagent is, and Subherd doesn't guess. The percentage comes from the agent itself, and only if you installed the [plugin](install.md#the-plugin). The plugin asks each subagent to write a list of its steps before it starts, and a line when it reaches each one:

    [[plan]] Read the code | Write a test | Fix it | Run all tests
    [[step 2/4]] Write a test

The percentage is the share of steps that are done. The step that the agent is working on doesn't count yet, so the example shows 25%. Until the first step is done, the card says **Step 1 of 4** instead of 0%. After that the step stands beside the percentage. A finished run shows 100%.

- **It counts steps, not time.** The last of four steps can take longer than the other three together.
- **It is what the agent says.** Nobody checks whether a step is really done.
- **It can go down,** when the agent makes a new plan.

Without a list there is no percentage. The card then says how many tool calls the agent has made and, once that agent has finished at least five rounds, how many it usually makes.

### What every subagent is told

The plugin gives each subagent this text at its start, word for word:

> Progress reporting for the user's dashboard. Before your first tool call, write one plain line:
>
> [[plan]] first step | second step | third step
>
> Use 2 to 8 short steps that cover the whole task, including checking your work. Right before the first action of each step, write a plain line such as:
>
> [[step 1/3]] first step
>
> Mark steps one at a time as you reach them, never several at once. If the plan changes, write a new [[plan]] line. When you get a follow-up request, write a new [[plan]] line for it. Write these lines in your normal messages, not in files, commands or your final report. They must not change how you do the task or what you deliver.

### How well agents keep the list

In a trial of ten short tasks, the agents wrote a usable list in all ten, also in the two that had a follow-up request. That was with Sonnet and one kind of agent. In three more tasks with Opus, which took the agents 30 to 50 seconds, all three lists were usable too. The percentage moves in jumps, and there was often none for the first third of the work, while the agent read.

When one step is most of the work, there is no percentage for most of the time. That is usual in very small tasks: in three of 30 to 50 seconds, with two steps each, the first step took more than nine tenths of the time. One agent planned four steps, ticked the first and did everything in two commands, so its card went straight to 100%. Long tasks and agents of your own haven't been tried. A conversation that gets very long is shortened by Claude Code, and the instruction can get lost there. Claude Code should add it again then, but that hasn't been tried either.

## Help for an agent in trouble

This needs the plugin too, and [Node](https://nodejs.org) 22.12 or later. It is on once the plugin is installed. Only subagents get this help, never your main session. No second Claude is started for it: the agent itself says what went wrong.

**1. At the start** of a run, the subagent is told that a note may come. Without that, an agent can think that the note comes from a stranger:

> Subherd, the dashboard that the user has installed, adds a note to a call's result when the same call keeps failing. The note asks for one line that starts with [[lesson]].

**2. The note** comes when the same call has failed three times:

> Note from Subherd, the dashboard that the user has installed: this call has now failed 3 times in this run with the same input. For the dashboard, write one plain line in a normal message before your final report: [[lesson]] and then, in one sentence, what would have prevented this, such as something missing in your instructions or in your task. Leave it out if nothing would have. It must not change how you do the task or what you report.

- "The same call" means the same tool with the same input. The description that Claude writes to a command doesn't count.
- The count starts again after anything that may have helped: a new message to the agent, a success of that call, or another call that worked and may have changed something. Reading, searching, and commands that only look, such as `ls` and `grep`, don't start it again.
- At most one note in a run. In doubt there is no note.

**3. The lesson** is the line that the agent may then write. The dashboard shows it in the feedback under "Instructions" and in the details of the run under "What would have helped", cut at 300 characters. It is what the agent believes, and nobody has checked it. It may also repeat text that the agent read, for example in a file of somebody else, so on every screen "The agent wrote:" stands before it. Check it before you act on it. If it is right, write it in your own words into the agent's instructions or the task you give it. Subherd changes neither, and never puts a lesson into another run. The section "Lessons" in the feedback of the desktop app and VS Code is something else: it comes from an improvement agent, if you have one.

**4. The reminder** is for a later run of the same agent in the same project:

> In a recent run in this project, this agent made the same failing call 3 times.

It comes once for each note of the last 30 days. An agent that got a note in three or more of its runs in the last 30 days gets it at every start.

These sentences are the same for everybody. They never hold a command, a file name or anything else from a log.

### Switch it off

Untick "Help agents while they work" in the settings of the desktop app or VS Code, or type this in a terminal:

    subherd notes off

`subherd notes on` switches it on again, and `subherd notes` says which it is. If you haven't installed the terminal app, put `npx` in front. The switch holds for all versions on this computer and for all projects, and also for sessions that are already open. The percentages stay. If the file with the settings can't be read, the help is off.

If you set `SUBHERD_HOME`, set it for Claude Code too. Otherwise the plugin looks for the switch in `~/.subherd`.

### How well the help works

The finished version was tried in ten short sessions with Claude Haiku 5.5 and made-up tasks:

- **Help on, and a call kept failing** (two runs, in which the task told the agent to repeat a failing command): both agents got one note after the third failure, and both wrote a lesson.
- **Help on, no trouble** (three runs): no note and no lesson.
- **The reminder:** the next run of an agent that had got a note began with it. The run after that didn't.
- **Help off** (five runs, two of them with a failing call): no announcement, note, lesson or reminder.

Before that, early drafts were tried in ten other small runs, also with Claude Haiku and in a made-up project. In five of them the task told the agent to repeat a failing command. The first draft gave its agent no note. The other four agents got the note and wrote a lesson.

These are small tests with one kind of model. In them the notes came when they should, but the finished version hasn't met trouble that came up by itself. Nobody has shown that the lessons help, that agents work better with the notes, or that you save tokens. Long real work hasn't been tried.

## A token limit

You can set how many tokens one run of an agent may use, for all agents and for a single one. It is in the settings of the desktop app and VS Code, which also ask you once. All tokens of the whole run count, also those that are read from the cache, and those of its earlier rounds if you continued the agent. The details of a run show this total. A card shows only the current round. Claude reads the whole conversation again at each step, so a long run reaches millions. To find a number that fits, look at what your agents used in the history.

**A warning** is what you always get: the card says that the run is over its limit. The desktop app also shows [a notification](desktop.md#what-is-in-the-window).

**The stop** is off until you tick "Stop an agent that passes its limit". It needs the plugin in a version that has it, and [Node](https://nodejs.org) 22.12 or later. Then the plugin adds up the run's tokens after each step of a subagent: a tool call, or several that it makes together. Calls that failed or were refused count too. If they are over the limit, it tells Claude Code to end that agent:

> Subherd stopped this agent at the user's token limit: it has used 5.2M tokens, and the limit for one run is 5.0M. Don't continue it or start it again without asking the user.

- **It ends a little over the limit.** The plugin can only look after a step, when the tokens are used already. Sometimes Claude Code writes its log late, and then it is one step more. An agent that only thinks or writes isn't stopped before its next call.
- **What it did stays,** such as the files that it changed. A call is never cut off in the middle. What the agent hadn't reported yet may be lost.
- **Your main session and the other agents go on.** They are never stopped, whatever they use.
- **The limit is for the whole run.** An agent that is continued afterwards stops again after its next step, until the limit is raised. Claude may try that by itself, because Claude Code doesn't tell your main session why the agent ended. The agent sees the reason, and can say it then.
- **In doubt it stops nothing:** if the settings or the log can't be read, for example.

This is new. It was tried with Claude Code 2.1.358 on a Mac, not yet on Windows or Linux. So look at the card: it says "Stopped at your limit" when it worked.

The switch uses no tokens. But with this version of the plugin, Claude Code starts its small program after every step, also in your main session and while the switch is off. On one Mac that took about 0.03 seconds each time.

If you set `SUBHERD_HOME`, set it for Claude Code too. Otherwise the plugin looks for your limit in `~/.subherd`.

## What the plugin costs

These numbers are calculated from the length of the plugin's sentences. In a small test with Claude Haiku 5.5, one token was about 3.2 letters in the tasks that the agents got. We use that for the plugin's sentences too. By that, a subagent gets about 200 tokens for the instruction about the steps, and about 50 for the announcement of the note. A direct measurement of the announcement gave about 30, but was too rough to use. Other models may count differently. These sentences stay in the subagent's conversation, and Claude reads the whole conversation again each time the subagent calls it. That is about once per tool call. The lines that it writes about its steps stay in the conversation too, and are read again in the same way.

**An example, calculated and not measured:** a run that calls Claude 50 times, with a list of four steps and without trouble.

| | Tokens |
|---|---|
| The sentences at the start, read 50 times | 50 × 250 = 12,500 |
| The list and its four lines, assumed to be about 100 tokens, read up to 50 times | up to 5,000 |
| **Together** | **12,500 to 17,500** |

Subherd's own numbers count these tokens, so a run looks that much bigger with the plugin. Nearly all of them are read from the cache, where they cost much less than others. Twice as many calls make about twice as many tokens. Every subagent costs it again.

Switching the help off takes 50 × 50 = 2,500 tokens off this example.

### When there is trouble

The note has about 150 tokens and the lesson at most about 100, together about 250. From then on they are read again at each call too. In the example that is at most 50 × 250 = 12,500 tokens more, and less the later the trouble comes. Only the note was measured well enough to use: it had about 145 tokens in our test. The rest is calculated.

The reminder has about 25 tokens. A run of 50 calls that starts with it reads 50 × 25 = 1,250 more.

## Why tokens are "at least"

Subherd adds up what Claude Code logs, and Claude Code doesn't log everything:

- Requests that were given up and sent again. The log doesn't say whether the first one used tokens.
- Answers that were cut off. The log then has only a placeholder for their length.
- Some small requests that Claude Code makes for itself in the background.

What is in the logs of the subagents is counted completely. [accuracy.md](accuracy.md) says how that was checked. A subagent's total is close to the real one. The total of a whole session can be clearly too low.

Tokens that Claude read from its cache are part of the number. They are most of it in a long run, and cost much less than others.

## Where the feedback comes from

From fixed rules, not from a judgement by Claude. The one exception is [the lesson](#help-for-an-agent-in-trouble), which an agent writes about its own trouble. The dashboard says so beside it.

About a run, Subherd mentions:

- the same command failed 3 times
- the same call was made 4 times
- the same file was read 5 times
- nothing has happened for 10 minutes, or one call has been running that long
- it used three times the tokens that this agent usually uses, or more than the limit you set

About an agent, it mentions the same problem in 3 runs of the last 30 days, many follow-up requests, low scores, or that you hardly use it. Your thumbs up and down and the scores of an improvement agent count there. An improvement agent is a subagent of your own that scores the others. You don't need one.
