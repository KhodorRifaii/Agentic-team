# Claude Code facts this repo relies on

Re-confirmed from the official docs on 2026-12-01 (Claude Code 2.1.333 installed locally).
If the docs change, this file and the agent files must change with them.

Sources:
- Subagents: https://code.claude.com/docs/en/sub-agents
- Skills: https://code.claude.com/docs/en/skills

## 1. Subagents can start subagents, up to three levels

> "By default, a subagent can spawn subagents of its own, up to three layers below the main conversation."

The limit is set with `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`. Status: confirmed.

## 2. The tool is named `Agent`; `Task` is an alias

> "In version 2.1.63, the Task tool was renamed to Agent. Existing `Task(...)` references in settings and agent definitions still work as aliases."

Status: confirmed. This repo writes `Agent` and rejects `Task` in non-manager agents.

## 3. The `Agent(type, ...)` allow-list only works in the main session

> "The `Agent(agent_type)` allowlist syntax applies only to an agent running as the main thread with `claude --agent`. In a subagent definition, listing `Agent` in `tools` lets that subagent spawn subagents of its own while the depth limit allows it, but any type list inside the parentheses is ignored."

Status: confirmed. Consequence: the `manager` must be started as the main session (`claude --agent manager`). Only the manager gets `Agent(...)`.

## 4. Skill frontmatter is optional; project skills load from `.claude/skills/`

> "All fields are optional. Only `description` is recommended so Claude knows when to use the skill."

> Project: `.claude/skills/<skill-name>/SKILL.md` (from the docs' skill location table, scope "Sessions in this repository").

Status: confirmed. Requiring `name` and `description` (and `name` equal to the folder name) is this repo's own convention, enforced by `scripts/validate.sh`, not a Claude Code rule.

## 5. A main-session agent continues a subagent with `SendMessage`

> "Claude uses the `SendMessage` tool with the agent's ID or name as the `to` field to resume it. `SendMessage` doesn't require agent teams to be enabled."

Status: confirmed in the docs. Consequence: `SendMessage` is added to the manager's `tools`. Not yet run end to end; see `docs/open-items.md` once it exists.

## 6. `claude --agent <name>` starts a session as that agent

> "Pass `--agent <name>` to start a session where the main thread itself takes on that subagent's tool restrictions and model:"

`claude --help` lists `--agent <agent>`. Status: the flag is confirmed. That each of the five roles starts cleanly with its own tools is UNVERIFIED until a role is actually launched (planned in a later step).

## 7. Other facts used

- `--allowedTools` and `--permission-mode` appear in `claude --help` (checked locally).
- `--max-turns`: CONFIRMED in the CLI reference (https://code.claude.com/docs/en/cli-reference, checked 2026-12-01): "Limit the number of agentic turns (print mode only). No limit by default." It is absent from the local `claude --help` on 2.1.333. Subagent frontmatter also has `maxTurns`. A live check is still due in Step 4.
- Frontmatter `model: inherit` is documented: "`model` ... `sonnet`, `opus`, `haiku`, `fable`, a full model ID such as `claude-opus-5-5`, or `inherit`." Status: confirmed.
