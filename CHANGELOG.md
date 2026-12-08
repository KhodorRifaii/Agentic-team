# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

### Fixed

- Tests: the temp folders made by `tmpDir()` and `repoCopy()` (agentic-repo-, agentic-test-, agentic-home-, ...) are now removed when each test process ends, also on an early exit or Ctrl-C. About 110,000 used to pile up in the system temp folder. `test/temp-cleanup.test.mjs` runs the helpers with a private temp folder and checks nothing is left, and that a folder the helpers did not make is not touched.

## [0.3.1] - 2026-12-08

### Added

- Guard: a QA shell rule. qa-engineer has no Write or Edit tool, so its Bash and PowerShell were its only way to change files, and the hook did not check them. The hook now reads QA's command text in one linear pass (quotes, heredocs and their `$(...)`, PowerShell here-strings, `cd`, `( )`, `sh -c`, `cmd /c`, `eval`, `iex`, `pwsh -Command`, `$(...)` and backticks two levels deep) and refuses: redirects and `sed -i`, `perl -i`, `tee`, `cp`, `mv`, `rm`, `touch`, `mkdir`, `truncate`, `ln`, `chmod`, `dd of=`, `curl -o`, `wget -O`, `tar -x`, `unzip`, `patch`, `prettier --write`, `eslint --fix`, `npm version`, `find -delete` and the PowerShell file cmdlets that write outside its folders; every `git` subcommand not on a read-only list, and `git -c` except display-only settings; and any command it cannot follow (a `cd` not followed by `&&`, `cd -`, a script fed on stdin, an unclosed `$(`, deeper nesting). Same BLOCKED text and section 9 report as the other rules; the refusal names the real OS temp folder. A guardrail, not a sandbox: variables, scripts, other languages, `xargs`, `find -exec` and write tools not on its list get past it (docs/troubleshooting.md). A path over 4096 characters is refused before any file system walk, so a deep path cannot push the hook past its timeout.

### Changed

- Guard, after the second security and QA review: a `cd` in a pipeline or a background list no longer moves the folder the guard checks against; `~user`, `~+`, `~-`, an unquoted `{a,b}`, `[x]` or `?` in a write target, and `CDPATH` or `GIT_*` settings are refused as commands the guard cannot follow; a QA folder that is a link to another project folder (build -> src, out -> .git) is not allowed; git read commands that write a file or run a program (`--output`, `--ext-diff`, `--upload-pack`, `--exec`, `grep -O`, `-u`, a fetch refspec) count as writes; `git -c` is allowed again for display-only settings. qa-engineer's instructions now say to run formatters and linters in check mode only.
- Guard, after the third QA check: git long options are matched by unique prefix, so `git grep --open-f=...`, `git fetch --upload-p=...` and `git archive --ex ...` are refused like the full names (`--no-ext-diff` stays allowed); a `*` in a folder part of a write target (`rm tmp/l*/app.js`) is refused because it can reach a link inside `tmp/` (`rm tmp/*.log` and `cp src/*.js tmp/` stay allowed); each refusal of a command the guard cannot follow now names its own reason (GIT_* variable, brace in a target, `~user`, `CDPATH`, stdin script, nesting); `GIT_PAGER=cat|less`, `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0` and `GIT_CONFIG_NOSYSTEM=1` are allowed (other `GIT_*` stay refused); a git read command given a program-running option says so instead of 'not on the read-only list'. Pin tests for `git reset --hard` and the `git apply` options.
- Guard: QA's tmp/, build/, dist/ and other folders count as allowed only if their real path stays inside the project (a linked `dist/` used to count), for the Write tool too.
- Guard: `git push` behind more than 32 global options is now blocked for the builders. The linear shell parser backs up the push regex (whose 32-option bound keeps it fast) and can only add a block. Defining a git alias (`git -c alias.*`, `git config alias.*`) is refused for the builders too, since an alias can rename push. The word false block (`git commit -m "... git push ..."`) stays: lifting it would let a parser miss allow a real push.
- README "What is enforced", Limits and docs/how-it-works.md describe the QA shell rule and its bypasses; "QA never edits" still rests partly on QA's instructions (held in 2 live runs of the guard hook on 2026-12-07).

## [0.3.0] - 2026-12-07

Third release. Other coding tools (the `AGENTS.md` charter, generated agent files for Codex and Antigravity, a guardrail hook shim for Codex), a harder guard, and refusals that say what was blocked, why, and what to report. Outside Claude Code only one role-identity run in Antigravity was done; nothing else in this release was live-tested in another tool.

### Added

- Other coding tools (2026-12-06). Everything here is generated only; one headless `qa-engineer` run in Antigravity checked role identity only (see `docs/tool-facts.md`).
  - AGENTS.md charter: project installs write the team charter (roles, shared rules, how to start a role) as a marked block in `AGENTS.md`; the rest of the file is kept byte for byte. `--no-agents-md` skips it; `--global` and `--state-only` never write it. A linked `AGENTS.md` is kept, never written through; bad markers, other links, folders, non-UTF-8 or read-only files stop the install before anything is written.
  - Import walk-up rule: a marked `@AGENTS.md` import goes into the first existing `CLAUDE.md`, `.claude/CLAUDE.md` (as `@../AGENTS.md`) or `CLAUDE.local.md`. If none exists but a parent folder has one, the project gets a `CLAUDE.md` with only the import; with none at any level (the installer stops at the home folder), nothing is created, because Claude Code 2.1.277 and later reads `AGENTS.md` directly. An existing whole-line import, or a memory file that links to `AGENTS.md`, is kept.
  - Adapters and `--tools`: `--tools codex,antigravity` generates `.codex/agents/<role>.toml` and `.agents/agents/<role>.md` from the role files. Each file has a LIMITS line naming what that tool cannot express (tool lists, models, maxTurns, keys it does not read); `disallowedTools` is applied; a role without a tools line is refused. `scripts/adapters.mjs` previews the files; `scripts/lib/frontmatter.mjs` reads role files strictly.
  - `docs/tool-facts.md`: what each of 10 tools reads, with sources, read dates and UNVERIFIED marks, checked by the validator; plus one offline Codex prompt render (not a live run).
  - Codex guardrail hook: with `--tools codex` (not with `--no-hooks`) the installer copies `codex-hook.mjs` next to the guard and merges one PreToolUse entry (`Bash|apply_patch`) into `.codex/hooks.json`, keeping other hooks. The shim checks every path an `apply_patch` touches and refuses a patch it cannot read for roles with write limits. It can tell roles apart only in subagents Codex spawns: the 0.171.0 release schema and source send `agent_type` (the role, or `default`) for those and nothing for the main session; not in the docs and not live-tested (UNVERIFIED). Indented patch headers, patches run through the shell (for roles with write limits only in the one heredoc shape Codex intercepts; any other shell form is refused), linked git worktrees and POSIX paths with a backslash are handled. Antigravity and Gemini CLI get no hook: their hook input names no agent.
  - The skills CLI pin stays at 1.10.0 (1.10.1 read, not adopted); `claude plugin validate --strict` passes on 2.1.337.
  - README: an Other coding tools table with what each tool gets and what has been run, and a What changed in 0.3.0 section. `docs/tool-facts.md` records that Gemini CLI's free and Google AI Pro / Ultra access moved to Antigravity CLI on 2026-06-18 (its README, read 2026-12-06).

### Security

- The manager may no longer write `.agentic-team/memory.json` or `.agentic-team/shared/`: `memory.json` picks the state folder, so writing it let the manager widen its own write area (for example to `.claude/settings.json`), and `shared/` holds the team rules.
- The `git push` rule no longer backtracks for seconds on long Windows paths or repeated `-C`/`-c` options (a hook that runs past its timeout lets the tool run). `-c`/`-C` now always takes a value. Option values are read as quoted strings, escapes and plain characters, so `--git-dir=".git"`, `--namespace="a b"` and `-c core.sshCommand="ssh -i k"` before `push` are caught. The `git push` and `npm publish` rules look at most 32 options or words ahead, and the download rules stop at the next `curl`, `wget` or `iwr`, so a padded command of a few hundred KB is checked in milliseconds instead of running past the hook timeout (where the call would be let through).
- The Claude Code guardrail entry (project `.claude/settings.json` and plugin `hooks/hooks.json`) sets `timeout: 10`; the command-hook default is 600 s. Re-running the installer adds it to an existing entry and keeps a timeout you set.
- `SECURITY.md` and `docs/how-it-works.md` now say why `.agentic-team/` should stay in `.gitignore`: the installed guard script there runs on every matched tool call.

### Changed

- Guardrail refusals, from the Claude hook and the Codex shim alike, now say what was blocked (`BLOCKED: <tool> by <role>`), why the rule exists, and that routing around a refusal counts against the agent's work in review. `shared/agent-rules.md` gains section 9: stop, never route around a refusal, report it as `Rule break: ...` (or `Guard false block: ...` when the call only mentioned the words, then reword); the manager records rule breaks in the role's lessons and QA fails a refusal that was routed around.
- The installer help, the generated files and the `AGENTS.md` charter now state the same status: one Antigravity role-identity run, nothing else live-tested outside Claude Code. Generated Codex files say the guardrail hook may run there (UNVERIFIED, only for subagents Codex spawns); Antigravity files say it does not run.
- The release identity check (`validate.mjs --release`) allow-lists a second commit, 5f0e503 (PR #9: a hand-typed display name with the correct noreply email), by the maintainer's decision of 2026-12-07; history is not rewritten.

### Known limits

- The Codex hook shim never checks the main Codex session (only spawned subagents carry the role, by Codex 0.171.0's source, not its docs). Its Windows command has not run. Not live-tested.
- The builder rules look at most 32 options or words ahead of `git push` or `npm publish`.
- CI: all five jobs (Linux and Windows on Node 22 and 24, macOS on Node 22) passed tests, the validator and the selftest in run 47679918338 on commit 5569734. Nothing was tried by hand on a real Windows machine.

## [0.2.0] - 2026-12-03

Second release. Model per job, a guardrail hook, solo mode, optional Obsidian memory mode, Node 22 and 24, and fixes from live testing (22 headless runs, plugin install from the marketplace, memory mode in the Obsidian app). The lists below cover everything since the project started, including what shipped in 0.1.0 on 2026-12-02.

### Added

- Upgrades (2026-12-02): model per job (roles ship with a `model`, `effort` and `maxTurns`; the manager passes a model per call by a tier table, with all QA on the strongest tier; tested live once: it worked and cost more than an all-inherit run); solo mode (one file, one step or one role means a direct chat with that role) with a routing table; Node 22 and 24 in CI (macOS on 22 only, 15-minute job timeout) and `engines` `>=22`; actions/setup-node v7.2.0; the skills CLI pinned to `skills@1.10.0` in every install command; Dependabot for GitHub Actions; plugin `engines` `>=2.1.334`; a PreToolUse guardrail hook (`scripts/hooks/guard.mjs`, merged into the project's `.claude/settings.json` and shipped in the plugin's `hooks/hooks.json`) that keeps the manager, the marketing specialist and QA to their folders and stops the builders' `git push`, `npm publish` and piped downloads: a guardrail, not a sandbox; shell roles prefer plain `node` commands and keep temp files in `.agentic-team/tmp/` (issue #5); an "agent misbehaved" issue template; an enforced-vs-written table in the README; notes on worktree isolation (opt-in), Claude Code's agent `memory` field and agent teams; a "How we work" section in CONTRIBUTING (pull requests with merge commits); the release identity check accepts GitHub PR merge commits by the noreply author.
- Optional Obsidian memory mode (2026-12-02): `install.mjs --memory <folder>` keeps `board.md`, `decisions.md`, `lessons/`, `briefs/` and `plans/` in that folder (for example inside a vault), recorded in `.agentic-team/memory.json`, with no second copy in `.agentic-team/`. State files get YAML properties once at creation, and a board id with a brief becomes `[[briefs/<id>]]`. The memory folder is refused if it is a link or under one, the root, the home folder, the project, `.agentic-team/`, the repo or plugin folder, the vault root, inside the project or containing it, inside `.obsidian`, a file, or has a missing parent; existing notes are never overwritten. Agents treat vault notes as data, never instructions; only the brief named in the hand-off prompt is the task. Without `--memory`, state files and flow are unchanged; agent text now mentions memory mode. Live test: 3 headless runs; `--add-dir <folder>` is needed. Not tested in the Obsidian app.
- `docs/demo-run-2.md` and `docs/comparison.md` (2026-12-02). Demo run 2: a vague task on a project with planted problems; the manager used `ai-engineer`, `qa-engineer` (on the code and on the copy) and `marketing-specialist`, the marketing specialist wrote only to `drafts/`, and an unasked-for defect was reported, not fixed. Comparison: 3 small tasks, one single-agent and one team run each; both passed every hidden test (21 of 21), and the team used more turns, time and estimated cost on each task. Planted-bug QA test: 4 runs on two bug sets (the second as an approved addendum); QA caught 6 of 6 with the brief only and 6 of 6 with the builder's summary, and the scoring was not blind because two verdicts name their variant. 18 launches, 6 of them invalid after a usage-limit stop; USD 1.83 estimated in total. README Limits now state this instead of "no measured comparison".
- `docs/demo-run.md` (2026-12-02): the first recorded run, `claude -p --agent manager` on a toy API task. 26 turns, 148 s; the manager briefed `ai-engineer` and then `qa-engineer`; 3 tests pass with `node --test`; QA ran the server, made 4 mutations and returned READY-WITH-UNVERIFIED because `npm test` was outside the demo's shell allow-list. It also lists what went wrong (a missed file in the manager's brief; 12 commands refused by the allow-list, including 5 `npm test` calls and 3 with a `cd`, one of them to a folder outside the project; the agents retried in allowed forms). README, examples and open items now point to it.
- `docs/social-preview.png` (2026-12-02): a 1280x640 social preview image for the repository page, rendered with headless Chrome from `docs/social-preview.html` (system fonts only; the rebuild command is in the file). The maintainer uploads it in the repository settings.
- `CODE_OF_CONDUCT.md` (2026-12-02): a short original code of conduct (expected behaviour, what is not accepted, how to report, what happens next). Reports start as an issue titled `Conduct report` with no details, and the maintainer arranges a private channel, so no email address is published. README and CONTRIBUTING link it, and the validator requires it.
- `ai-engineer` is now a full-stack AI engineer (2026-12-02): frontend, backend and APIs, database, auth, tests and AI features, with `shared/engineering-checklists.md` (stack choice, API, database, auth and security, testing, deployment as a draft, how-to-run). Prompt work moved to `prompt-engineer`; its skill links now cover API design, security, PostgreSQL tables, migrations and web app testing.
- `prompt-engineer` replaces `project-manager` (2026-12-02): it writes, tests and improves prompts as drafts with 3 test examples each, has no shell, and marks results UNVERIFIED unless an allowed model ran them. The manager now writes specs, task lists and status reports itself. A validator rule keeps the old role name out of every file except this changelog.
- Five agents for Claude Code: `manager`, `ai-engineer`, `qa-engineer`, `marketing-specialist` and `project-manager`, each with a skills list, and a template for new roles.
- Shared rules: approvals (draft-only for anything external), agent rules (untrusted input, who writes which file, the QA gate), and brief, report, board, decisions and lessons templates.
- `install.mjs`: installs chosen roles (or `--all`) into a project or the user Claude folder, with `--dry-run`, `--no-skills`, `--force`, `--yes` and `--global`. It checks every third-party skill command against one pattern before writing anything, runs skill commands without a shell, refuses to write through symlinks, never overwrites lessons, `board.md` or `decisions.md`, writes a launcher per role for sh and Windows, and ends with a summary and next steps.
- `.agentic-team/bin/board-append.mjs`: appends one board or lesson line from stdin and never shrinks the file.
- Setup skills: `/assemble` picks and installs a team and writes a marked block into the project's memory file through `scripts/claude-md-block.mjs`; `/new-agent` adds a role.
- Checks: `node --test`, `scripts/validate.mjs` (agent rules, tool lists, safety text, skill rows, a private-data scan, README and workflow rules), `scripts/build-skills-md.mjs --check`, `scripts/check-readme.mjs` and `scripts/selftest.mjs`.
- Docs: README, how it works, design decisions with quoted sources, open items, troubleshooting, and format examples for every role.
- Community files: contributing and security guides, issue and pull request templates.
- CI: `node --test` and the validator on Linux, macOS and Windows with Node 20 and 22.
- Plugin route (experimental): the repo is also a Claude Code plugin and marketplace, with `/agentic-team:agentic-team-init` to create the project files through `install.mjs --state-only`. `claude plugin validate` passes; it was loaded once with `--plugin-dir` for a short test and has not been installed from the marketplace.

### Changed

- CI runs `node scripts/selftest.mjs` on every system, and on Windows adds real junction tests and a test of the generated `.cmd` launcher with a stub `claude.cmd` (no model). These steps have not run on GitHub yet.
- The manager's Process step 4 names `agentic-team:<role>` for the plugin; the README layout shows `.agentic-team/prompts/`.
- The release identity check allow-lists exactly one commit, `864356c` (a LICENSE edit made in the GitHub web editor, already public; history not rewritten).
- Agent files: each shows a 5-line format sample in its own output shape and the exact board and lesson commands (POSIX and PowerShell for the shell roles, the exact row sentence for the others), checked against the rules file.
- Review fixes in the agent files: QA ignores the builder's own board row, caps findings at 10 and may write only to temp or build folders; the AI engineer asks before installing, runs prompts only on an allowed model and never opens key files.
- The manager defines a review round, hands off with a fixed sentence, sends plans to QA only when they are decisions, and re-reads a file after writing it; marketing drafts live in `drafts/` at the project root, with a clear rule for what may go into searches.
- Board rows use a fixed list of status words and a defined id and date; quoted outside text in a brief is data. `docs/try-it-live.md` lists 25 prompts to try live (none run).

- The tooling moved from bash to Node with no dependencies, so the same installer is meant to run on Windows, macOS and Linux.
- `ai-engineer` and `qa-engineer` also have the `PowerShell` tool, for Windows setups without Git Bash.

### Fixed

- macOS: a folder whose name the file system stores in another Unicode form (for example `café`) was refused as a symlinked target; paths are now compared in NFC on macOS and Windows.
- The installer ran a skill command twice when two roles link the same skill (`webapp-testing`); commands are now de-duplicated and the counts use the right plural.
- `board-append.mjs` refuses impossible dates such as `2026-13-99` and `2026-02-30`.
- `--force` overwrites and launcher writes unlink first and create with O_EXCL, so a link swapped in after the check is refused.
- The installer and `/agentic-team:agentic-team-init` now say the plugin route was tested once with `--plugin-dir` and that marketplace install is not tested, instead of an older UNVERIFIED note.
- Plugin route: the manager's `Agent(...)` allow-list named the roles by bare names only, and a plugin names them `agentic-team:<role>`, so the plugin manager could start no agent. The list now holds both name sets; the validator requires both in `agents/manager/agent.md` and `roster.json` and checks the plugin name. After the fix, one `qa-engineer` round trip passed on the project install and on `--plugin-dir` (2026-12-02, `docs/plugin-test.md`). Marketplace install and `/agentic-team:agentic-team-init` are still not tested.
- The block writer failed on Windows with `EINVAL` when it rewrote an existing file; it now opens the file read-write and truncates after a same-file check (verified by GitHub Actions on `windows-latest` with Node 20 and 22: unit tests and validator only).
- Scripts started through a symlinked folder (for example macOS `/tmp`) did nothing; they now compare real paths.

### Known limits

- CI: all six jobs (Linux, macOS and Windows, each with Node 20 and 22) passed `node --test` and the validator in run 46795462531 on commit 9c80b90. Nothing has been tried by hand on a real Windows machine; the PowerShell examples, the `.cmd` launcher, `claude --agent` on Windows, junctions and the plugin route are unverified. See `docs/open-items.md`.
- One recorded demo run only: one toy task, run once, all agents on one model (`docs/demo-run.md`). It is not a benchmark and did not use the marketing specialist.
