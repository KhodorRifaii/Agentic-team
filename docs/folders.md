# Folders the team uses

| Path | Written by | Purpose |
|---|---|---|
| `.claude/agents/<role>.md` | installer | One agent file per installed role |
| `.claude/skills/` | installer | The setup skills `assemble` and `new-agent` |
| `.claude/settings.json` | installer (merge) | The guardrail hook entry; `--no-hooks` skips it |
| `.agentic-team/shared/` | installer | Approval rules, agent rules and templates; the manager may not write here |
| `.agentic-team/tmp/` | installer | Scratch folder; QA may write here |
| `.agentic-team/bin/` | installer | Launchers (sh and `.cmd`), `board-append.mjs`, `hooks/` and `lib/` (the guard) |
| `.agentic-team/briefs/<id>.md` | manager | One brief per task, from `shared/brief-template.md` |
| `.agentic-team/plans/` | manager | Specs, task lists, status reports |
| `.agentic-team/prompts/` | prompt-engineer | Prompt drafts with their test examples. Created by the installer only when `prompt-engineer` is installed |
| `drafts/` | marketing-specialist | Drafts only; nothing is posted or sent. Created by the installer only with that role |
| `.agentic-team/board.md` | manager (subagent runs), any agent with a shell (direct chat) | Task board: id, owner, status, one-line result, date |
| `.agentic-team/decisions.md` | manager | Dated one-line decisions with reasons |
| `.agentic-team/lessons/<role>.md` | manager (subagent runs) | One dated line per lesson |
| `AGENTS.md` (marked block only) | installer | The team charter: roles, the shared rules, how to start a role. Other coding tools read `AGENTS.md`. `--no-agents-md` skips it |
| `.codex/agents/<role>.toml`, `.agents/agents/<role>.md` | installer, only with `--tools codex` or `--tools antigravity` | Agent files for Codex and Antigravity, generated from the role files; not live-tested, except one role-identity run in Antigravity. Edited copies are a conflict until `--force` |
| `.agentic-team/bin/hooks/codex-hook.mjs`, `.codex/hooks.json` | installer, only with `--tools codex` and without `--no-hooks` | The guardrail for Codex: the shim, and one PreToolUse entry merged into the project's Codex hooks (other hooks kept). Codex asks you to review and trust it. Not live-tested |
| `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` (marked block only) | installer | One import line, `@AGENTS.md` (`@../AGENTS.md` in `.claude/CLAUDE.md`), so Claude Code loads the charter even though a memory file exists. Written into the first of these that already exists. If none exists here but a parent folder has one (Claude Code counts those too), the installer creates `CLAUDE.md` with only the import. If there is none at any level, nothing is created. The installer stops looking at the home folder when the project is inside it; that is its own choice, and whether Claude Code also stops there is UNVERIFIED. With no memory file at all, Claude Code 2.1.277 and later reads `AGENTS.md` directly. Skipped when the file already imports it or links to `AGENTS.md` |

Optional memory mode (`--memory <folder>`): `.agentic-team/memory.json` records the folder, and these move there; the rest stays in `.agentic-team/`.

| File | Without `--memory` | With `--memory <folder>` |
|---|---|---|
| board | `.agentic-team/board.md` | `<folder>/board.md` |
| decisions | `.agentic-team/decisions.md` | `<folder>/decisions.md` |
| lessons | `.agentic-team/lessons/<role>.md` | `<folder>/lessons/<role>.md` |
| briefs | `.agentic-team/briefs/<id>.md` | `<folder>/briefs/<id>.md` |
| plans | `.agentic-team/plans/` | `<folder>/plans/` |
| prompts, shared rules, launchers, `board-append.mjs` | `.agentic-team/` | `.agentic-team/` (unchanged) |
| `memory.json` | not present | `.agentic-team/memory.json` |

In memory mode, links to briefs carry the memory folder name, `[[<folder>/briefs/T3]]`, so two projects in one vault do not collide. Keep drafts in the project's `drafts/` folder and cite them as `drafts/<file>`.

The installer warns, without refusing, when another team memory folder with the same name exists in the same vault; use a different folder name per project.

The installer (`node install.mjs`) creates `.agentic-team/briefs/` and `.agentic-team/plans/`. `drafts/` is created by the installer only when `marketing-specialist` is installed. The rules behind this table are in `shared/agent-rules.md`.

In the plugin route, `/agentic-team:agentic-team-init` creates the same `.agentic-team/` folders and `drafts/` (through `install.mjs --state-only`); the agents and skills stay in the plugin, so no `.claude/` files are written.
