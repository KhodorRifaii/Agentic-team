# Folders the team uses

| Path | Written by | Purpose |
|---|---|---|
| `.agentic-team/briefs/<id>.md` | manager | One brief per task, from `shared/brief-template.md` |
| `.agentic-team/plans/` | manager | Specs, task lists, status reports |
| `.agentic-team/prompts/` | prompt-engineer | Prompt drafts with their test examples. Created by the installer only when `prompt-engineer` is installed |
| `drafts/` | marketing-specialist | Drafts only; nothing is posted or sent. Created by the installer only with that role |
| `.agentic-team/board.md` | manager (subagent runs), any agent with a shell (direct chat) | Task board: id, owner, status, one-line result, date |
| `.agentic-team/decisions.md` | manager | Dated one-line decisions with reasons |
| `.agentic-team/lessons/<role>.md` | manager (subagent runs) | One dated line per lesson |

The installer (`node install.mjs`) creates `.agentic-team/briefs/` and `.agentic-team/plans/`. `drafts/` is created by the installer only when `marketing-specialist` is installed. The rules behind this table are in `shared/agent-rules.md`.

In the plugin route, `/agentic-team:agentic-team-init` creates the same `.agentic-team/` folders and `drafts/` (through `install.mjs --state-only`); the agents and skills stay in the plugin, so no `.claude/` files are written.
