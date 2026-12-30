---
name: open
description: Opens the Subherd dashboard, which shows live what your subagents do, in a new terminal window.
disable-model-invocation: true
allowed-tools:
  - Bash(node "${CLAUDE_PLUGIN_ROOT}/open.mjs")
  - Bash(echo "End of the result.")
  - PowerShell(node "${CLAUDE_PLUGIN_ROOT}/open.mjs")
  - PowerShell(echo "End of the result.")
---
Result:

!`node "${CLAUDE_PLUGIN_ROOT}/open.mjs"; echo "End of the result."`

Repeat the sentence of the result that starts with "Subherd" exactly, and nothing else. If a command follows on the next line, show it below, unchanged, in a code block. Don't run it. If no sentence starts with "Subherd", say only: "Subherd needs Node 22.12 or later, which was not found: get it from https://nodejs.org."
