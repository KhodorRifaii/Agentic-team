# Plugin and allow-list test

A short live test of the manager's `Agent(...)` allow-list on both install routes, on 2026-12-02 with Claude Code 2.1.334. It is one round trip per route, not a full test of the plugin.

## The bug it found

The manager's allow-list named the other roles by their bare names only: `Agent(ai-engineer, qa-engineer, marketing-specialist, prompt-engineer)`. A plugin names its agents `agentic-team:<role>`. Loaded as a plugin, the manager reported "Available agents: none", so it could not start any role. With the scoped names it listed all four, and with both name sets in one list it worked too.

The fix: the allow-list now names each role twice, once bare (project install) and once as `agentic-team:<role>` (plugin). The validator requires both sets in `agents/manager/agent.md` and `roster.json`, and checks the scoped names against the plugin name in `.claude-plugin/plugin.json`.

## What was run after the fix

The same prompt on both routes: list the agents you can start, then ask `qa-engineer` to reply with exactly `PONG`, and write no files.

Project install:

```sh
cd <temp project>
node <repo>/install.mjs --all --no-skills --yes
claude -p --agent manager --permission-mode acceptEdits --allowedTools "Bash(node *)" --output-format json "<prompt>"
```

Result: "Available agents: ai-engineer, marketing-specialist, prompt-engineer, qa-engineer", then "Reply: PONG". 2 turns, one `qa-engineer` subagent, no refused commands.

Plugin, loaded from the repo folder:

```sh
cd <repo>
claude -p --plugin-dir . --agent agentic-team:manager --permission-mode acceptEdits --allowedTools "Bash(node *)" --output-format json "<prompt>"
```

Result: "Available agents: agentic-team:ai-engineer, agentic-team:marketing-specialist, agentic-team:prompt-engineer, agentic-team:qa-engineer", then "Reply: PONG". 2 turns, one `agentic-team:qa-engineer` subagent, no refused commands, no files written in the repo.

## Tested

- Loading the plugin with `--plugin-dir`.
- The manager as the main session with `claude --agent manager` and `claude --agent agentic-team:manager`.
- One subagent round trip (`qa-engineer`) on each route.

## Not tested

- Installing from the marketplace (`/plugin marketplace add`, `/plugin install`).
- `/agentic-team:agentic-team-init` in a real session.
- The marketplace on another machine, Windows, or an interactive session.
- The other three roles as subagents of the plugin manager, and any real task through the plugin.
