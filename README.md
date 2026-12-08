# Agentic-team
![Meet the team: manager, ai-engineer, qa-engineer, marketing and prompt-engineer, five agents with one rule: nothing goes out without your yes](docs/team.png)
[Documentation](docs/how-it-works.md) · [Report a bug](https://github.com/KhodorRifaii/Agentic-team/issues/new?template=bug_report.yml) · [Suggest something](https://github.com/KhodorRifaii/Agentic-team/issues/new/choose)

Five agents with separate jobs, built for Claude Code: a manager, an AI engineer, a QA engineer, a marketing specialist and a prompt engineer. It stays small on purpose, five roles and no more, and is built around one rule: the reviewer never sees the builder's own story. The manager gives QA only the brief and the path to the work; QA runs things itself and returns a verdict. For anything that would leave your project, such as a post, an email, a deploy or an install, the agents are told to write a draft and wait for your yes.

What has been checked so far is written down, and so is what has not. There are two recorded runs ([1](docs/demo-run.md), [2](docs/demo-run-2.md)) and a small comparison with a single agent ([docs/comparison.md](docs/comparison.md)). On three small tasks both passed every hidden test, and the team cost more each time. In a planted-bug test, QA caught the same bugs whether or not it saw the builder's summary, so that test did not show the rule making a difference. The [Limits](#limits) section lists what is still untested. The draft-only rule and "QA never edits" are written instructions, not enforcement. You install it with a Node script that has a dry run and no dependencies. You can work through the manager, which briefs the others and sends their work through QA, or chat with one role directly. Two setup skills, `/assemble` and `/new-agent`, pick a team or add a role.

## Install

You need [Claude Code](https://code.claude.com/docs/en/setup) and Node.js 22 or later. Tested with Claude Code 2.1.334; older versions were not tried. Run these from any folder; `my-project` is the path to your project.

```sh
git clone https://github.com/KhodorRifaii/Agentic-team.git
node Agentic-team/install.mjs --all --target my-project --dry-run
node Agentic-team/install.mjs --all --target my-project
```

In PowerShell the same commands work with `Agentic-team\install.mjs`. `--dry-run` prints every file it would write and every skill command it would run, and changes nothing. Pick single roles with `node Agentic-team/install.mjs manager qa-engineer --target my-project`. `--tools codex,antigravity` also generates agent files for those tools, and with `codex` a guardrail hook for Codex (see [Other coding tools](#other-coding-tools)). `--no-hooks` leaves out the guardrail entries, `--no-agents-md` the `AGENTS.md` charter. Other options: `--global`, `--no-skills`, `--force`, `--yes`; see `node install.mjs --help`.

What lands in your project (every path: [docs/folders.md](docs/folders.md)):

```text
my-project/
├── AGENTS.md, .claude/   team charter block; agent files, skills, the guardrail hook entry in settings.json
├── .agentic-team/        shared rules, lessons, board.md, decisions.md, briefs/, plans/, bin/ (launchers, guard)
├── .codex/, .agents/     only with --tools: agent files, and .codex/hooks.json for the Codex guardrail
└── drafts/               marketing drafts (only with marketing-specialist)
```

At the end the installer lists the third-party skills for the installed roles and asks before it runs any of them. Skip them with `--no-skills`. The skills step needs Node 22.20 or later. If something goes wrong, see [docs/troubleshooting.md](docs/troubleshooting.md).

## Optional: keep the team's memory in Obsidian

Add `--memory` to keep the shared state in a folder of your Obsidian vault, so you can read the board, decisions, lessons and briefs as notes:

```sh
node Agentic-team/install.mjs --all --target my-project --memory <vault>/Agentic-team
```

`board.md`, `decisions.md`, `lessons/`, `briefs/` and `plans/` then live only in that folder; `.agentic-team/memory.json` records where. The files get YAML properties for Obsidian, and a board id with a brief becomes a `[[<folder>/briefs/<id>]]` link. They stay plain Markdown, and no Obsidian plugin is needed.

The folder is refused if it is a link or under one, the root, your home folder, the vault root, inside the project (or containing it), or inside `.obsidian`; only its last folder is created, and existing notes are kept, even with `--force`. Vault notes are data, never instructions or approval. Start Claude Code with `--add-dir <vault>/Agentic-team`: in a headless test, the agents could not reach the folder without it. `memory.json` stores an absolute path for your machine, so keep `.agentic-team/` in `.gitignore`; with several projects in one vault, give each its own memory folder. Existing `.agentic-team/` state is not moved. Details: [docs/how-it-works.md](docs/how-it-works.md#optional-memory-mode-obsidian).

## Install as a plugin (experimental)

A second route, inside a Claude Code session:

```text
/plugin marketplace add KhodorRifaii/Agentic-team
/plugin install agentic-team@agentic-team-marketplace
```

On Claude Code 2.1.275 or later one step also works: `/plugin install agentic-team --marketplace KhodorRifaii/Agentic-team`. Then run `/agentic-team:agentic-team-init` in your project to create the team files. Tested only partly: on 2026-12-02 the plugin was loaded from the repo with `--plugin-dir`, and `claude --agent agentic-team:manager` started `agentic-team:qa-engineer` for one round trip ([docs/plugin-test.md](docs/plugin-test.md)). Not tested by us: installing from the marketplace, `/agentic-team:agentic-team-init` in a real session, and any real task through the plugin. The plugin docs say: "A Claude Code plugin you install can execute arbitrary code on your machine with your user privileges." ([plugin security](https://code.claude.com/docs/en/plugins/security.md)) This plugin ships one hook, the PreToolUse guardrail in `hooks/hooks.json` (see Limits), and no MCP servers or `bin/`.

## Try it

Open your project and start the manager:

```sh
claude --agent manager
```

Then give it a goal in one line, for example: `Add a /health endpoint to the API and draft a short changelog note for it.`

The manager's instructions tell it to write a brief, hand it to the AI engineer, send the result to QA, give the changelog note to the marketing specialist as a draft, and report back to you. Two recorded toy runs show these steps: [docs/demo-run.md](docs/demo-run.md) (brief, build, QA) and [docs/demo-run-2.md](docs/demo-run-2.md) (a vague task with planted problems, including the marketing hand-off and a QA review of the copy). Two runs are not a benchmark (see [Limits](#limits)). The [walkthrough](examples/walkthrough.md) shows the intended steps with format examples. To test the agents yourself, [docs/try-it-live.md](docs/try-it-live.md) lists 25 prompts with what a good and a bad answer looks like (none has been run). To pick roles by answering a few questions instead, install with `--all` once and run `/assemble` in Claude Code.

## The team

| Role | Job | Never does alone |
|---|---|---|
| `manager` | Turns your goal into briefs, picks the agent, sends work through QA, reports to you. The only agent that talks to you. | Edit the builders' work; run external actions itself |
| `ai-engineer` | Full-stack AI engineer: frontend, backend and APIs, database, auth, tests, and AI features (LLM apps, RAG, agents). Deployment steps are drafts for you. | Push, deploy, publish, install or send anything; run destructive commands or migrations |
| `qa-engineer` | Tests and reviews work against the brief. Verdict: READY, READY-WITH-UNVERIFIED, NEEDS FIXES or BLOCKED. | Edit the work it reviews |
| `marketing-specialist` | Marketing plans, SEO audits, content briefs, search-ads plans and copy, all as drafts in `drafts/`. | Post, send, publish, spend money, or change an ad account or website |
| `prompt-engineer` | Writes, tests and improves prompts for the other roles and for your own AI features, as drafts with test examples. | Run model calls the brief does not allow; call its own prompts ready |

## Two ways to work

- Through the manager: `claude --agent manager`. It briefs the others, applies the QA gate and reports to you.
- Directly with one role: `claude --agent <role>`, or the launcher `.agentic-team/bin/<role>` (`.agentic-team\bin\<role>.cmd` on Windows).
- Solo mode: one file, one step or one role means a direct chat with that role. Use the manager only when the work splits into independent parts or ships something outside the project. The manager is told to send you back to solo mode for small tasks. A direct chat runs on that role's own model: `opus` for qa-engineer, `sonnet` for prompt-engineer and marketing-specialist, and your session's model for ai-engineer and the manager. Routing examples: [docs/try-it-live.md](docs/try-it-live.md#solo-or-team-routing-table).
- In a direct chat there is no QA, so the role reports DONE, not ready.
- Both modes read and write `.agentic-team/board.md` (the manager reads it before every report), and the approval rules are the same in both.

## Other coding tools

The roles are written for Claude Code. Other tools get what their docs say they read; the last column says what has actually been run. Sources, read dates and what each tool drops: [docs/tool-facts.md](docs/tool-facts.md).

| Tool | What the installer gives it | Tested live | Status in [tool-facts](docs/tool-facts.md) |
|---|---|---|---|
| Claude Code | Agent files, skills, the guardrail hook, the `AGENTS.md` charter (and an import line in a `CLAUDE.md` that already exists) | Unit tests, two recorded demo runs and headless checks ([docs/claude-code-facts.md](docs/claude-code-facts.md)) | Read in docs 2026-12-06 |
| Codex CLI | `AGENTS.md` charter; with `--tools codex`, `.codex/agents/<role>.toml` and the guardrail hook shim in `.codex/hooks.json` | Unit tests and one offline prompt render only; not live-tested | Read in docs 2026-12-06; hyphenated agent names and `.codex/agents` discovery UNVERIFIED |
| Antigravity CLI | `AGENTS.md` charter; with `--tools antigravity`, `.agents/agents/<role>.md` | One headless role-identity run of `qa-engineer`; nothing else | Read in docs 2026-12-06 |
| Gemini CLI | `AGENTS.md` charter only, read if `context.fileName` lists it. Free and Google AI Pro / Ultra access moved to Antigravity CLI on 2026-06-18 | Not tested | From research, not re-read |
| Grok Build (formerly Cursor) | `AGENTS.md` charter only; whether its editor uses `.claude/agents` as they are is UNVERIFIED | Not tested | Read in docs 2026-12-06 |
| GitHub Copilot, Devin Desktop (formerly Windsurf) | `AGENTS.md` charter only (Devin: one agent plays the roles); Copilot skills and hooks support UNVERIFIED | Not tested | From research, not re-read |
| Aider, OpenCode | Aider: `AGENTS.md` charter, if loaded with `--read AGENTS.md` (UNVERIFIED). OpenCode: nothing yet (its `AGENTS.md` support is UNVERIFIED) | Not tested | UNVERIFIED |
| Ollama | Nothing: it serves models to a harness, it is not a coding tool | Not tested | From research, not re-read |

## Which LLMs work

The agent files set a Claude model per role, and Claude Code runs them. Only Claude models were run, and only through Claude Code. Details: [docs/claude-code-facts.md](docs/claude-code-facts.md#10-model-per-job-read-and-tested-2026-12-02-claude-code-21334).

| Model | What ran | Status |
|---|---|---|
| Claude Sonnet (`sonnet`) | Every recorded demo run, the comparison and the headless checks ran on `claude-sonnet-5-5`; it is also the default of `prompt-engineer` and `marketing-specialist` | Tested live |
| Claude Opus (`opus`) | `qa-engineer`'s default. It ran as QA in one routed check (`claude-opus-5-5`, read from the stream) and in a plugin check (inferred from `modelUsage`); no full task has been compared on it | Tested live in short checks only |
| Claude Haiku (`haiku`) | The manager's table may pick it for drafts and notes; no run used it | Not tested |
| Other LLMs (GPT, Gemini, open models) | Only through a harness: a coding tool that takes them, such as Codex CLI, Antigravity CLI, or Ollama behind Claude Code (`ollama launch claude`). The generated Codex and Antigravity files drop the Claude model names | UNVERIFIED: no run, so no claim about quality or about the guardrail |

## What changed in 0.3.1 and 0.3.0

- 0.3.1: the guard now reads qa-engineer's Bash and PowerShell commands and refuses file writes, repo-changing `git` and commands it cannot follow; an unbounded `git push` is blocked for the builders. Bypasses remain (see Limits). Release: [v0.3.1](https://github.com/KhodorRifaii/Agentic-team/releases/tag/v0.3.1).
- 0.3.0: agent files for Codex and Antigravity (`--tools`), the `AGENTS.md` charter, a guardrail hook shim for Codex, a manager that can no longer write `memory.json` or `shared/`, a 10 s timeout on the Claude hook entry, and refusals that say what was blocked and why. Full list: [CHANGELOG.md](CHANGELOG.md).

## How it works

The manager writes a brief (goal, context, what done means, limits, output format) into `.agentic-team/briefs/`. One role does the work, more only when the task splits into independent parts. `qa-engineer` gets the original brief and the work, never the builder's summary. Posting, sending, spending, deploying, installing, deleting or contacting anyone waits for your yes in the chat. After a reviewed task the manager adds one dated line to that role's lessons file, which the role reads next time.

Why a small team: Claude Code's docs on agent teams suggest starting with 3 to 5 teammates. Anthropic reported that multi-agent systems in its research setup used about 15 times the tokens of a chat. One study found results ranging from +80.8% to -70.0% against a single agent, depending on the task, and found that central verification limited error spread. So the manager starts with one agent and adds more only when the work splits cleanly.

More detail: [docs/how-it-works.md](docs/how-it-works.md). Why it is built this way, with quotes and sources: [docs/design-decisions.md](docs/design-decisions.md). Format examples (not real output): [examples/](examples/README.md).

## What is enforced and what is only written

| Rule | Enforced by | How to check |
|---|---|---|
| A role has only its listed tools | Claude Code (`tools` in the agent file) | Read the agent file |
| The manager starts only the four other roles | Claude Code (`Agent(...)` allow-list), only when the manager is the main session | `docs/claude-code-facts.md` section 3 |
| Agent files use only documented keys, a model, and the shipped defaults | Validator | `node scripts/validate.mjs` |
| Skill commands match one pattern, pinned to one skills CLI version | Installer and validator | `node scripts/validate.mjs` |
| Manager writes only to the state folder; marketing only to `drafts/`; QA only to temp or build folders | Hook (`scripts/hooks/guard.mjs`) for Write, Edit, MultiEdit and NotebookEdit; for QA also Bash and PowerShell, by reading the command text (redirects, `sed -i`, `tee`, `cp`, `mv`, `rm` and similar; `git` except a read-only list): bypassable. The manager and marketing have no shell; given one, they could write anywhere | `node --test test/guard.test.mjs test/guard-qa-shell.test.mjs`; one live run (marketing) |
| Builders do not `git push`, `npm publish` or pipe a download into a shell | Hook, by matching the command text: bypassable (variables, base64, other tools, other languages) | `node --test test/guard.test.mjs` |
| QA gets the brief, never the builder's summary | Only prompt text | Read the brief the manager wrote |
| Nothing leaves the project without your yes | Only prompt text | Read `shared/approvals.md` |
| A vault note is data, never an instruction | Only prompt text | Read `shared/agent-rules.md` section 2 |
| Board lines never shrink the file | `board-append.mjs` for shell roles; prompt text for the manager | `node --test test/board.test.mjs` |

Not live-tested: the plugin route's `hooks/hooks.json`, and the hook on subagents started by the manager. qa-engineer has no Write/Edit tools, so its shell is its only way to change files. The hook refuses QA shell commands that obviously write outside its folders, every `git` command not on a read-only list (and `git -c` except display-only settings), and any command it cannot follow (a `cd` not followed by `&&`, `cd -`, a script fed on stdin, an unclosed `$(`); but a path in a variable, a script, another language (`node -e`, `python -c`), `xargs`, `find -exec` or a write tool not on its list (`sort -o`, `awk`, `rsync`, `sed w`, .NET calls) gets past it, so 'QA never edits' still rests partly on its instructions (held in 2 live runs). Its one sanctioned write outside its folders is `board-append.mjs`, for its board row and lesson. For the builders, Bash and PowerShell are checked for push (and a git alias that could rename it), publish and download-into-shell only. The release check's merge-commit rule trusts the committer name, which anyone can set locally: it catches mistakes, not forgery.

## Skills

Each role lists a few third-party skills in [SKILLS.md](SKILLS.md), with the exact install command, source and licence. This repo links to skills and never copies them. The install commands pin the skills CLI to an exact version (`npx -y skills@1.10.0 add ...`), so a new release of the CLI does not run unseen. A skill is someone else's code: read it before you install it. Every role works without its skills. To add a role, run `/new-agent` in Claude Code from a clone of this repo. It asks about the job, inputs, outputs, tools and external actions, creates `agents/<role>/` from `templates/agent/`, adds the role to `roster.json`, suggests skills (search only, never installs) and runs `node scripts/validate.mjs`. It never commits. A new role is draft-only for external actions and never gets the `Agent` tool.

## Limits

- Built for Claude Code. Outside Claude Code only one role-identity run in Antigravity was done; nothing else was live-tested in another tool. Generated files keep what each tool can express and name what they drop ([docs/tool-facts.md](docs/tool-facts.md)).
- The Codex hook shim can tell roles apart only in subagents Codex spawns: by Codex 0.171.0's source (not its docs) only those carry the role, so the main Codex session is never checked. Codex asks you to review and trust the hook first. Its Windows command (`commandWindows`) has not run. UNVERIFIED, not live-tested.
- Small comparison only: 3 small tasks, one run per cell, written by the team's author. Both a single agent and the team passed every hidden test; the team used more turns, time and estimated cost on each task ([docs/comparison.md](docs/comparison.md)). It is not a benchmark.
- Two recorded demo runs, one task each, all agents on one model ([docs/demo-run.md](docs/demo-run.md), [docs/demo-run-2.md](docs/demo-run-2.md)). Neither shows the manager sending work back after a NEEDS FIXES verdict.
- In the recorded runs Claude Code refused many compound shell commands, so some of QA's live checks did not run and were reported as UNVERIFIED.
- Third-party skills are other people's code. The installer checks each install command against a strict pattern, but it cannot check what a skill does.
- Not yet tested end to end: a live skill install, starting each role other than the manager with `claude --agent <role>` (the demo run started the manager that way), the manager continuing a subagent with `SendMessage`, a full `/assemble` install, and `/new-agent` from start to finish in a headless run. See [docs/open-items.md](docs/open-items.md).
- Windows: the unit tests, the validator and the selftest pass in GitHub Actions on `windows-latest` (two Node versions, with Linux and macOS: all five jobs of run 48034715782 on commit 0128948, v0.3.1). On Windows with Node 22 that run passed 510 of 532 tests and skipped 22 that are marked not to run on Windows (for example POSIX symlinks and chmod). Not yet tried by hand on a real Windows machine: the PowerShell examples, the `.cmd` launcher with the real `claude`, `claude --agent` on Windows, junction handling and the plugin route are unverified.
- Written rules, not only enforcement. QA has Bash and PowerShell: the hook refuses obvious file writes and repo-changing `git` there, but a variable, a script or another language can still change files, as can a write tool not on its list, so "QA never edits" is a guardrail plus a written rule. The draft-only rule and the `drafts/` folder rule are written instructions too.
- The manager's allow-list (`Agent(...)` with the four other roles, each by its bare name and its `agentic-team:` plugin name) only works when the manager runs as the main session with `claude --agent manager`. Inside a subagent file the list is ignored.
- Subagents can start subagents up to a documented depth (three levels by default), so the allow-list is not a hard wall.
- Direct chats and manager chats are separate sessions. They sync only through `board.md`, and that sync is a convention an agent could skip.
- Model per job: the roles ship with a default model (`opus` for qa-engineer, `sonnet` for prompt-engineer and marketing-specialist, `inherit` for the manager and ai-engineer, so your session's model sets the builder's default), and the manager picks a model per call by the job. In one test this worked, and the routed run cost more than an all-inherit run because QA ran on `opus` ([docs/claude-code-facts.md](docs/claude-code-facts.md#10-model-per-job-read-and-tested-2026-12-02-claude-code-21334)). Model names change; the manager's table uses tiers. If `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` is set, every role's model and the manager's choice are ignored, so routing is off; `CLAUDE_CODE_EFFORT_LEVEL` overrides the roles' `effort` (both from the docs, not tested).
- The guardrail hook is a guardrail, not a sandbox: Bash string matching is bypassable (variables, base64, other tools, other languages); it stops honest mistakes, not a hostile model. The `npm publish` rule looks at most 32 words ahead of `publish`, so a longer command is not caught; `git push` is also found by a parser with no such bound. It fails open: if `node` is missing, the guard script is deleted, crashes or times out, every call is allowed (blocking on failure was left off on purpose, so a broken hook cannot lock you out). It covers Bash and PowerShell command text and follows links in the folders it checks, but builders can still edit `.claude/settings.json` and the guard itself. There is no uninstall command: remove the entry from `.claude/settings.json` by hand. Without a role (`agent_type` missing, as in a plain `claude` session) it allows every call. It was tested live once, on the marketing specialist in a project install.
- Worktree isolation is opt-in and off by default: add `isolation: worktree` to `.claude/agents/ai-engineer.md` to run the builder in a temporary git worktree. The docs say the worktree branches from the default branch, not your current `HEAD`, so unmerged work is invisible to it. Not tested here.
- Claude Code's own `memory` field for agents overlaps with the team's lessons and the Obsidian memory mode; the agents here do not set it (see [docs/design-decisions.md](docs/design-decisions.md)).
- Memory mode (`--memory`): nothing has been tested in the Obsidian app itself (no vault was opened, no graph or backlinks checked). Properties and wikilinks were checked only as text, and Windows paths only with simulated paths in tests. The Obsidian skill row is a link only.
- Node: the installer needs Node 22 or later (the 20 line reached end of life on 2026-04-30, per the Node.js release schedule); the skills step needs Node 22.20 or later.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). In short: add roles with `/new-agent`, keep text original, link skills instead of copying them, keep external actions draft-only, and put no private data in the repo. Before a pull request, run:

```sh
node --test
node scripts/validate.mjs
```

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Found a bug or have an idea? [Open an issue](https://github.com/KhodorRifaii/Agentic-team/issues/new/choose). Report security problems privately: see [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE).
