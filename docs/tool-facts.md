# Other coding tools: facts this repo relies on

What each coding tool reads, and what this repo generates for it. Same idea as [claude-code-facts.md](claude-code-facts.md): if a tool's docs change, this file and the generators must change with them.

Outside Claude Code, one role has run once: `qa-engineer` in Antigravity CLI, a role-identity check only (see [Antigravity: one live run](#antigravity-one-live-run)). Nothing else for a tool other than Claude Code has been live-tested: the files for Codex and Antigravity, and the Codex hook, are generated from the Claude files and checked by unit tests.

Status words:

- **Read in docs 2026-12-06**: read in the tool's official docs on that date while building the generators.
- **From research, not re-read**: taken from the research note of 2026-12-06, which read the official page; not re-read while building.
- **UNVERIFIED**: the research could not confirm it from an official page, or it rests on one secondary source. Do not rely on it.

## What each tool reads

| Tool | Context file | Agent files | This repo generates | Status | Source | Read |
|---|---|---|---|---|---|---|
| Claude Code | `CLAUDE.md`; `AGENTS.md` only when no `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` exists (2.1.277+); a `CLAUDE.md` with `@AGENTS.md` imports it | `.claude/agents/*.md` | Native agent files; the `AGENTS.md` charter, and a one-line import in a `CLAUDE.md` that already exists | Read in docs 2026-12-06 | [Memory](https://code.claude.com/docs/en/memory) | 2026-12-06 |
| Codex CLI | `AGENTS.md` | `.codex/agents/<name>.toml`: `name`, `description`, `developer_instructions`; optional `model`, `model_reasoning_effort`; an agent file can only switch capabilities off: `features.shell_tool`, `apps`, `plugins`, `memories`, `request_permissions_tool`; effort levels depend on the selected model. UNVERIFIED: hyphenated agent names (every docs example uses underscores, and the docs set no rule) and whether Codex discovers `.codex/agents` in a project installed here | `.codex/agents/<role>.toml` with `--tools codex`; generated, not live-tested | Read in docs 2026-12-06 | [Subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) | 2026-12-06 |
| Antigravity CLI (`agy`) | `AGENTS.md`, `GEMINI.md` | `.agents/agents/<name>.md` with YAML: `name`, `description`, `tools`, `mainAgent`, `subagent`, `model` (`inherit`, `flash`, `pro`), `commandExecutionPolicy`, `mcpServers`, `skills` | `.agents/agents/<role>.md` with `--tools antigravity`; generated, not live-tested except one headless `qa-engineer` run (below) | Read in docs 2026-12-06 | [Discovery](https://antigravity.google/docs/customization-discovery/), [Subagents](https://antigravity.google/docs/subagents) | 2026-12-06 |
| Gemini CLI | `GEMINI.md`; `AGENTS.md` only if `context.fileName` lists it | `.gemini/agents/*.md` | The `AGENTS.md` charter only (no agent files yet) | From research, not re-read | [GEMINI.md](https://geminicli.com/docs/cli/gemini-md/), [Subagents](https://geminicli.com/docs/core/subagents/) | 2026-12-06 |
| Grok Build (formerly Cursor) | `AGENTS.md`, `.cursor/rules/*.mdc` | `.cursor/agents` and `.claude/agents` in the editor; `.grok/agents` loads only with the "Include Third-Party Plugins, Skills, and Other Configs" setting on, and the Terminal UI reads only `.grok/agents` | The `AGENTS.md` charter; whether the editor uses `.claude/agents` as they are is UNVERIFIED (not tried) | Read in docs 2026-12-06 | [Subagents](https://docs.grok.com/build/agents-window/subagents), [Rules](https://docs.grok.com/build/agents-window/rules) | 2026-12-06 |
| GitHub Copilot | `AGENTS.md`, `.github/copilot-instructions.md` | `.github/agents/*.agent.md` | The `AGENTS.md` charter only; skills and hooks support UNVERIFIED | From research, not re-read | [Repository instructions](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions), [Custom agents](https://docs.github.com/en/copilot/reference/custom-agents-configuration) | 2026-12-06 |
| Devin Desktop (formerly Windsurf) | `AGENTS.md` | UNVERIFIED: none found in the docs the research read | The `AGENTS.md` charter only: one agent plays the roles | From research, not re-read | [AGENTS.md](https://docs.devin.ai/desktop/cascade/agents-md) | 2026-12-06 |
| Aider | UNVERIFIED: its conventions page does not mention `AGENTS.md`; load it with `--read AGENTS.md` | None | The `AGENTS.md` charter only | UNVERIFIED | [Conventions](https://aider.chat/docs/usage/conventions.html) | 2026-12-06 |
| OpenCode | UNVERIFIED: `AGENTS.md` support comes from a secondary source | `.opencode/agents/*.md` | Nothing yet | UNVERIFIED | [Agents](https://opencode.ai/docs/agents/) | 2026-12-06 |
| Ollama | None: it serves models to a harness (for example `ollama launch claude`) | None | Nothing | From research, not re-read | [Claude Code integration](https://docs.ollama.com/integrations/claude-code.md) | 2026-12-06 |

## Renames

- Cursor became Grok Build on 2026-11-30, and its docs moved to docs.grok.com. The date comes from one secondary source ([Wikipedia](https://en.wikipedia.org/wiki/Cursor_(company))); the new docs pages confirm the new home. UNVERIFIED beyond that.
- Windsurf's docs now live under Devin Desktop ([docs](https://docs.devin.ai/desktop/cascade/agents-md)). From research, not re-read.
- Google's Gemini CLI docs carry the banner "Unpaid tier and Google One users: Gemini CLI was replaced by Antigravity CLI on June 18th, 2026" ([Gemini CLI subagents](https://geminicli.com/docs/core/subagents/), read 2026-12-06). Gemini CLI still ships releases (from research, not re-read).

## What the generated files keep and drop

Each generated file carries a `LIMITS` line that lists what its tool cannot express. In short:

| Claude agent field | Codex `.toml` | Antigravity `.md` |
|---|---|---|
| `name`, `description`, instructions | Kept (`developer_instructions`) | Kept (the body) |
| `tools` | Dropped: Codex agent files have no tool list. Roles without Bash or PowerShell get `features.shell_tool = false` | Mapped only to names on the Antigravity subagents page: Read to `read_file`, Edit to `edit_file`, Write to `write_file`, Bash and PowerShell to `run_command`, SendMessage to `send_message`, `Agent(...)` to `invoke_subagent`. The rest (Grep, Glob, WebFetch, WebSearch, Skill) is dropped, because an unmapped tool name may hang the subagent (a known issue on that page). UNVERIFIED: whether `tools` also limits a role used as the main agent (`mainAgent: true`), not only as a subagent |
| `model` | Dropped: Claude aliases do not name Codex models, so the parent's model is used | `opus` becomes `pro`; everything else becomes `inherit` |
| `effort` | Kept as `model_reasoning_effort` (the same five words exist in Codex; which levels work depends on the selected model) | Dropped: no such field |
| `maxTurns` | Dropped | Dropped |
| `Agent(...)` allow-list, `SendMessage` (manager) | Dropped; the manager is told to start roles by name with the tool's own subagent feature | `invoke_subagent` and `send_message`; the list of role names is not expressed, and the manager gets `subagent: false` |
| The guardrail hook | `.agentic-team/bin/hooks/codex-hook.mjs` and one entry in `.codex/hooks.json` (not with `--no-hooks`); enforces only if Codex sends the role, UNVERIFIED (see below) | Not installed: its hook input names no agent (see below) |

So in Antigravity, and in Codex unless its hook input carries the role, the draft-only rule and "QA never edits" are instructions only. Codex cannot restrict a subagent's tools, sandbox or approval policy from the agent file ("`sandbox_mode`, `approval_policy`, `model_provider`, and `mcp_servers` don't override the parent configuration when placed in a custom agent file").

## Hooks in other tools

The guardrail (`scripts/hooks/guard.mjs`) decides by role. A tool's hook can only use it if the hook input names the agent that made the call.

| Tool | Hook file | Input the shim reads | How it blocks | Names the agent? | This repo | Status |
|---|---|---|---|---|---|---|
| Codex CLI | `.codex/hooks.json` (trusted projects only; each hook must be reviewed and trusted, and a changed hook is skipped until trusted again) | `tool_name`: `Bash` for shell commands and unified exec, `apply_patch` for file edits; both use `tool_input.command`; `cwd` | Exit code 2 with the reason on stderr (the docs also list a JSON `permissionDecision: "deny"`). An error, timeout or bad output can let the tool run (the docs' words) | Only for spawned subagents. The docs list `agent_type` only for SubagentStart and SubagentStop, but the PreToolUse input schema of the rust-v0.171.0 release has an optional `agent_type` (`codex-rs/hooks/schema/generated/pre-tool-use.command.input.schema.json`), and the 0.171.0 source (`core/src/hook_runtime.rs`, `subagent_hook_context`) fills it with the spawned subagent's role, or `default`. The main thread sends none, so a role run as Codex's main session is never enforced. UNVERIFIED: live behaviour (not run in Codex), and whether the role equals the `name` from the agent file | `--tools codex` installs the shim; without `agent_type` every call is allowed with a note, as in a plain Claude session | Read in docs and the 0.171.0 source 2026-12-06 ([Hooks](https://developers.openai.com/codex/hooks)); not live-tested |
| Antigravity CLI | `.agents/hooks.json` | `toolCall.name` (`write_file`, `edit_file` with `Path`; `run_command` with `CommandLine`) | JSON on stdout with `decision: "deny"` (exit-code and failure behaviour are not documented) | No: the input holds the conversation, workspace and model, not the agent | Nothing: the guard would allow every call | Read in docs 2026-12-06 ([Hooks](https://antigravity.google/docs/hooks)) |
| Gemini CLI | `settings.json`, `BeforeTool` | `tool_name`, `tool_input` | Exit code 2, or `decision: "deny"` | No | Nothing (no Gemini agent files either) | Read in docs 2026-12-06 ([Hooks reference](https://geminicli.com/docs/hooks/reference.md)) |

How the Codex shim maps calls: a `Bash` command (a string, or a list of strings joined with spaces; `tool_input.cmd` is also read, UNVERIFIED for unified exec) goes to the guard's Bash rules. An `apply_patch` becomes one Write per path in its `*** Add File:`, `*** Update File:`, `*** Delete File:` and `*** Move to:` lines, with relative paths resolved against the Codex `cwd`; one refused path refuses the patch. Header lines are trimmed the way Codex trims them, so an indented header still counts. A `Bash` command that holds `*** Begin Patch` and names `apply_patch` or `applypatch` is also checked as a patch: Codex 0.171.0 applies `apply_patch` run through the shell and sends only the `Bash` hook for it (read in its source, not in the docs). Codex 0.171.0 intercepts only one shape: a single statement `[cd <dir> &&] apply_patch <<TAG ... TAG` (or the list `[apply_patch, <patch>]`, or that statement as the script of `bash`/`zsh`/`sh -c` or `-lc`); with the `cd`, relative paths start from `<dir>`. Any other shell form runs the real `apply_patch` that Codex puts on the shell's PATH, from wherever the shell has moved (`cd ..; apply_patch`, a newline after the `cd`, a subshell, `pushd`, two `cd`s, `env -C`, `CDPATH`, a nested `bash -c "..."`, or anything after the heredoc), so the shim cannot know the folder. For the manager, marketing specialist and QA, the shim refuses those forms, and a `cd` target it cannot read without the shell (`$`, a backtick, a backslash, `~`, a glob). The builders are allowed. A patch with no readable path is refused for the manager, marketing specialist and QA, and allowed for the builders. The project is the nearest folder at or above the Codex `cwd` that holds an installed shim (so a linked git worktree or a copy uses its own folders), skipping candidates inside an `.agentic-team` folder or the state folder; if there is none, the folder that holds the shim the hook command names. The hook command holds the shim's absolute path in double quotes, because Codex gives non-plugin hooks no project-folder variable and runs them from the session folder: move the project and run the installer again. Not covered: MCP tools and any Codex tool other than `Bash` and `apply_patch` (the docs list no other file-writing tool); a patch built when the command runs, such as `apply_patch "$(cat p.txt)"` (no patch text in the command; Codex does not intercept it and the shell runs `apply_patch` itself); and any write a shell command makes without a patch.

## Codex: one offline check

`codex debug prompt-input` (Codex CLI 0.171.0) renders what the model would be given, without a model call. Run in a scratch project after `node install.mjs --all --no-skills --tools codex`, its output held the whole charter from `AGENTS.md` (the roles table and the rules). This is an offline prompt render, not a live run: it does not show that Codex lists or starts the generated `.codex/agents` files (UNVERIFIED, see above).

## Antigravity: one live run

On 2026-12-06, with `agy` 1.5.25 (Homebrew cask `antigravity-cli`), `agy --agent qa-engineer -p "<question>"` in a project installed with `--tools antigravity` loaded the generated `.agents/agents/qa-engineer.md`: the answer named the role `qa-engineer` and its hard rule "never edit the work I review". It was one short headless run with no tool use. A headless run that uses tools needs permission allow-rules, or the calls are denied: in a first test the "command" permission was denied.

Scope: one run, one tool version, role identity and charter only. Not tested: tool use, the `tools` mapping, write blocking, other roles, and hooks (none is installed for Antigravity).

## The AGENTS.md charter

A project install writes the team charter between `<!-- agentic-team:charter-start -->` and `<!-- agentic-team:charter-end -->` in `AGENTS.md`, and an import line between `<!-- agentic-team:import-start -->` and `<!-- agentic-team:import-end -->` in the first memory file that already exists: `CLAUDE.md` (`@AGENTS.md`), `.claude/CLAUDE.md` (`@../AGENTS.md`, because an import resolves from the file that holds it) or `CLAUDE.local.md`. The rest of each file is kept byte for byte. Claude Code reads `AGENTS.md` itself only when none of those three files exists in the working folder or any folder above it (2.1.277 and later; this repo is tested with 2.1.334). So when only a parent folder has one, the installer creates the project's `CLAUDE.md` with just the import and names the parent file; when there is none at any level (the installer's walk stops at the home folder when the project is inside it, by its own choice; whether Claude Code also stops there is UNVERIFIED; in the home folder `.claude/CLAUDE.md` is the user's own file and does not count), it creates nothing and prints a `skipped` line. With a memory file, the import makes the charter load. `--no-agents-md` skips both blocks.

By their docs, Codex, Antigravity, Copilot, Grok Build and Devin Desktop read `AGENTS.md` as it is. Gemini CLI reads it only when `context.fileName` lists it, and Aider only when it is loaded with `--read AGENTS.md`. None of this was tried.

The charter stays under 150 lines and well under 32 KiB, the default `AGENTS.md` size cap in Codex (from research, not re-read).
