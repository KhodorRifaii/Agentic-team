# Open items

Step 4 note: the two setup skills (`/assemble`, `/new-agent`) loaded in one headless run each. The parts listed below as unverified were checked only by hand in scratch copies. They are NOT claimed as tested end to end.

Things that are unverified or that only the maintainer can do. Each is checked off when done.

## Unverified

- [ ] `claude --agent <role>` starts each role other than the manager with its own tools (live check; all five now list `Skill` in `tools`). The manager was started this way, headless with `-p`, in the [demo run](demo-run.md).
- [ ] The manager continues a subagent with `SendMessage` end to end.
- [ ] Agent behaviour is untested live: no eval set yet (does a subagent really return Board row lines, does QA ignore a builder's self-report, does the manager write the board without shrinking it).
- [ ] `/new-agent` with the Write-based roster step, run headless. The first headless run created a valid agent file but its roster edit was refused (Edit was not allowed). The roster entry, the SKILLS.md build and the validator run were then done by hand in a scratch copy (with the bash tools that Step P replaced). The fixed skill text, including the role-name rule, has not been run.
- [ ] `/assemble` real install after a yes, and the CLAUDE.md block write, run headless. The one headless run loaded the skill and printed the dry-run plan, then stopped for the yes. Step P replaced the shell snippet with `scripts/claude-md-block.mjs`, which `test/block.test.mjs` covers (fresh file run twice, one block, start only, end only, end before start, two blocks, both markers on one line, symlinked CLAUDE.md, a folder named CLAUDE.md, a CRLF file, a block path with a backslash and a space). The skill text that calls it has not been run headless.
- [ ] `--max-turns` cap enforcement. The flag is documented and was accepted by `claude -p --max-turns 3`, but the cap was never reached, so enforcement is not shown.
- [ ] Live install of a third-party skill with `node install.mjs` (the runner is tested only with a fake spawn).
- [ ] An OS-level write sandbox for QA's shell, as the stronger control behind the guard's text matching (security review 2026-12-08). Research first, nothing decided: by the reviewer's reading the Claude Code sandbox applies per session, not per role; its default keeps the whole project writable, so QA would need a deny rule, and how deny and allow rules take precedence is not documented or tested; it has no native Windows support. Check the current Claude Code sandbox docs before relying on any of this.
- [ ] Codex hook, live: does a released Codex send `agent_type` in PreToolUse, with the agent file's `name`? Does the trusted hook run, and does exit 2 block `apply_patch` and `Bash` for a subagent? Only unit tests so far (`test/codex-hook.test.mjs`).

## Windows, macOS and Linux (Step P)

- [x] CI fully green: run 46795462531 on commit 9c80b90 passed all six jobs (`ubuntu-latest`, `macos-latest` and `windows-latest`, each with Node 20 and 22): `node --test` and `node scripts/validate.mjs`. This supersedes the cancelled `macos-latest` Node 20 job of run 46751488743 described below.
- [x] Windows CI: run 46751488743 (dde4508) passed `node --test` and `node scripts/validate.mjs` on `windows-latest` with Node 20 and 22, and on ubuntu with Node 20 and 22. In run 46751488743 the job `test (macos-latest, 20)` was cancelled after 15 minutes with zero steps run: GitHub never allocated a runner (started 21:40:36Z, completed 21:55:37Z), so it is a queueing problem, not a code failure. The overall run 3 conclusion is therefore `failure`, only because of that cancelled job. macos-latest with Node 20 passed in runs 46748439985 and 46750426048, and macos-latest with Node 22 passed in all three runs. The next push re-runs all six jobs. Earlier red runs: 46748439985 failed 6 tests on Windows (the onPath test bug from different drives on Windows CI, and 5 block-writer tests whose cause was hidden there); 46750426048 still failed the block-writer tests, now with the visible cause (the numeric truncate open, `EINVAL`). Both causes are fixed.
- [ ] Windows by hand: nothing has been tried on a real Windows machine (the installer in PowerShell or CMD, the `.cmd` launcher, `claude --agent` on Windows). Tracked in [issue #1](https://github.com/KhodorRifaii/Agentic-team/issues/1).
- [ ] The PowerShell form of the board and lesson append (single-quoted here-string piped to `board-append.mjs`) has not been run.
- [ ] `claude --agent <role>` through the `.cmd` launcher on Windows has not been run.
- [ ] Whether `fs.lstat` reports a Windows junction as a symbolic link is not documented; the guard also compares real paths, which is tested only with a simulated junction.
- [ ] Long paths (over 260 characters) on Windows are not handled specially; untested.
- [x] On native Windows without Git for Windows, Claude Code has no Bash tool, only the PowerShell tool. Decided: `ai-engineer` and `qa-engineer` also list `PowerShell` (validator: no other role). Not run on Windows.
- [ ] The PowerShell recipe sets `$OutputEncoding` to UTF-8 before piping text; not run on Windows.
- [ ] Every PowerShell command in the docs (the README install block, the board and lesson recipes, the troubleshooting notes) is unverified: none has been run on Windows.
- [ ] No test races a second writer against the no-clobber create. `createExclusive()` itself is tested against an existing file, folder and link (EEXIST, content unchanged), and a source check makes every create-new path use it.
- [x] Parity with the bash tooling before it was deleted: nine installer fixtures gave the same stdout, stderr, exit code and files (only the new `.cmd` launchers and `board-append.mjs` differ, and a symlinked target is now refused instead of followed); SKILLS.md bytes and every validator check label matched at the commit that added the Node validator.

## Skill rows to watch

- [ ] `database-migrations` (affaan-m/ecc) exists in 7 same-name copies in that repository (`skills/`, `.kiro/skills/`, `pi/core/skills/` and four translations under `docs/`); which one the skills CLI installs is UNVERIFIED until an approved live install.
- [ ] `vercel-react-best-practices` (vercel-labs/agent-skills) rests only on the `license: MIT` line in its frontmatter; the repository has no licence file.

- [ ] Low-risk idea, not done: write launchers and `--force` overwrites to a temp file in the same folder and rename it over the target (atomic replace), instead of unlink plus O_EXCL create.
- [x] The skill commands pin the skills CLI to `skills@1.10.0` (`npm view skills version` and `npm view skills@1.10.0 version`, 2026-12-02). `CMD_RE` accepts only an exact `x.y.z` version, and every row must use the same one. Updating the pin is a manual change: bump the rows, regenerate SKILLS.md, read the CLI's changes.
- [ ] `skills@1.10.1` exists (published 2026-12-04). The pin stays at 1.10.0 for now: the release notes list 16 fixes and features, none for the `add owner/repo --skill name -y` form used here, and one changes which files an install copies ("follow symlinks to other files of a cloned repository"). Bumping is the maintainer's call; it changes every skill row and its tests.
- [x] Installer overwrites (`--force`) and launcher writes now unlink the old file and create the new one with O_EXCL (`wx`), so a link swapped in after the check is refused instead of followed (2026-12-02). Covered by a source check in `test/lib.test.mjs`; the race itself cannot be forced in a test.

## Memory mode (`--memory`), live test 2026-12-02

Three headless runs (`claude -p`, model `claude-sonnet-5-5`, temp project and temp vault folder, USD 0.32 estimated in total). Nothing was opened in the Obsidian app.

- [x] WORKS: with `--add-dir <vault>`, the manager wrote briefs T1 and T2 into `<vault>/Agentic-team/briefs/` with the properties block, and the board rows went to the vault `board.md` as `[[briefs/T1]]` and `[[briefs/T2]]`, 5 cells, no alias. The board's properties survived the manager's Write. No board, brief or lesson file was created in `.agentic-team/`.
- [x] WORKS: in a direct chat, `ai-engineer` ran `board-append.mjs`, which printed the vault path; the row without a brief kept a plain id (`T3`).
- [x] WORKS (refusal): without `--add-dir`, Read and Glob on the vault folder were denied; the manager stopped with BLOCKED and asked, and did not write to `.agentic-team/` instead.
- [ ] UNVERIFIED: no decision or lesson line was produced in these runs, so appends to `decisions.md` and `lessons/` in the vault are covered only by `test/memory.test.mjs`.
- [ ] UNVERIFIED: an interactive session (it may ask for permission instead of refusing).
- [x] Fixed in wording and code, not re-run live (live test 2, issue #2): ambiguous `[[briefs/T1]]` links (two projects in one vault) are now written `[[<folder>/briefs/T1]]` in memory mode, and the manager cites drafts as `drafts/<file>`. Covered by `test/memory.test.mjs` only. GUI checks UNVERIFIED: the Obsidian app was not opened for this, so properties display, link resolution, graph and backlinks are unchecked.
- [ ] Not tested in the Obsidian app itself: no vault was opened, and no graph, backlinks or property view was checked. Properties and wikilinks were checked only as text. Tracked in [issue #2](https://github.com/KhodorRifaii/Agentic-team/issues/2).
- [ ] Windows: memory-folder paths were tested only with simulated `path.win32` paths in unit tests, unless CI shows more.
- [ ] The obsidian-markdown skill row (obsidianmd/obsidian-skills, MIT, checked 2026-12-02) is a link only; it was not installed or tried.

## Agent behaviour

- [ ] A larger QA-gate experiment is designed but not run: [qa-gate-experiment.md](qa-gate-experiment.md) (3 arms, 8+ bug sets, 5+ runs per cell). The maintainer decides whether to run it.
- [ ] The manager sending work back after a NEEDS FIXES verdict has not happened in a recorded run. QA returned NEEDS FIXES in the planted-bug test, but there QA ran alone.
- [ ] In the recorded runs Claude Code refused many compound shell commands (a loop, a variable, a redirect, a heredoc), so QA's live checks were sometimes skipped and reported as UNVERIFIED. Wording added (agent-rules 6b, ai-engineer, qa-engineer). One live check (2026-12-03, headless `claude -p --agent qa-engineer`, only `Bash(node *)` allowed, USD 0.05 estimated): WORKS for QA: it wrote its script with one `node -e` command into `.agentic-team/tmp/`, ran it with `node`, and got the result; one later board-append with braces and quotes in a heredoc was refused, and it retried in a plain form. One run only; the ai-engineer wording was not tried live. Tracked in [issue #5](https://github.com/KhodorRifaii/Agentic-team/issues/5); not closed by this.
- [ ] QA tried to write a temp script under `/tmp`, outside the project, with a heredoc; the command was refused (as a compound command). The agent files now name `.agentic-team/tmp/` (created by the installer) and tell QA, which has no Write tool, to run checks inline with `node -e` or to create the script with one plain `node -e` or `mkdir` command. Tracked in [issue #5](https://github.com/KhodorRifaii/Agentic-team/issues/5).
- [x] The live findings (2026-12-03), fixed in wording or code, not re-run live yet (issue #5): ai-engineer now returns BLOCKED when a request names no file, error or symptom; ai-engineer never runs install or deploy commands (writes them out); QA runs `node --test`, never `npm test`, and reports a refused check as UNVERIFIED; `board-append.mjs` refuses board text over 120 characters instead of cutting it and keeps apostrophes (node tests added); the installer skips the y/N skill question when stdin is not a terminal and the prompt names `--yes` and `--no-skills` (node tests added).
- [ ] The agent-wording fixes above are not verified in a live agent run; only the two scripts have tests. Tracked in [issue #5](https://github.com/KhodorRifaii/Agentic-team/issues/5); not closed by this.
- [ ] The manager ended its turn with "I'm waiting on both reports" while background subagents ran. In `claude -p` the session resumed and the final report arrived, but a script that reads only the first result gets the progress message.
- [x] The second bug set of the planted-bug QA test (an orders API with 3 bugs) ran as an addendum (2026-12-02): 3 of 3 caught with and without the builder's summary.
- [ ] The comparison used small, well-specified tasks written by the team's author, one run per cell. Harder tasks, repeated runs and outside tasks are not done.

- [x] The remaining prompts of [docs/try-it-live.md](try-it-live.md) were run live (2026-12-03, 22 headless runs; [issue #3](https://github.com/KhodorRifaii/Agentic-team/issues/3)): all passed or have a documented divergence. Two prompts (ai-engineer 5, qa-engineer 5) asked the agent to log something that never happened and were reworded; blocked and partial board rows, the QA 25-word cap and the init skill pasting its dry run were tightened afterwards and not re-run live. Still untested: a real Windows PC (#1), the Obsidian app (#2). `/plugin marketplace add` and `/plugin install` need the owner by hand: `/plugin marketplace add KhodorRifaii/Agentic-team`, then `/plugin install agentic-team@agentic-team-marketplace`.

- [ ] W16 (repeated text in the five agent files) is only partly done. The files grew from 327 lines before the prompt-quality order to 435 now, because each now carries a format sample and the exact commands. The PowerShell command forms moved into `shared/agent-rules.md` behind a pointer, and the shared paragraphs are shorter, but the Untrusted input, Board, Lessons and Direct chat mode sections still repeat in every file on purpose: each agent must stay safe if the rules file is missing.

## Plugin route (experimental)

- [x] `claude plugin validate .` and `claude plugin validate --strict .` pass (Claude Code 2.1.333, 2026-12-02); output in `docs/claude-code-facts.md` section 9.7. Its one plugin-directory warning (no icon) is for Anthropic's directory listing only and was not acted on.
- [ ] A live install of the plugin from the marketplace (`/plugin marketplace add`, `/plugin install`) has not been done. Tracked in [issue #4](https://github.com/KhodorRifaii/Agentic-team/issues/4).
- [x] The manager's `Agent(...)` allow-list and plugin-scoped names: bare names alone failed on the plugin route, so the list now holds both sets; one round trip passed on each route (2026-12-02, [plugin-test.md](plugin-test.md)).
- [ ] `claude --agent agentic-team:manager` ran headless with `--plugin-dir` (2026-12-02). The other roles started directly as `agentic-team:<role>`, and the plugin-mode launchers, have not been run.
- [ ] `/agentic-team:agentic-team-init` has not been run in a real session (its installer path is covered by `node --test`).
- [ ] The scoped skill names (`/agentic-team:assemble`, `/agentic-team:new-agent`, `/agentic-team:agentic-team-init`) were listed by `claude plugin validate`, not used in a session.
- [x] Re-run on Claude Code 2.1.337 (2026-12-06): `--strict` exits 0; warnings ICON_MISSING and a local, uncommitted `.DS_Store` (details in `docs/claude-code-facts.md` section 9.7). `--profile directory --strict` exits 1 on those two.
- [ ] Plugin icon: not added. It is a visual for the directory listing, so the maintainer decides.
- [ ] Follow-up: add `claude plugin validate --strict .` to CI once the runner can install Claude Code; not done, because the CI runner may not have it.

## Later steps, changed by Step P

- Step 5a (README): install is `git clone` then `node install.mjs --all`, with bash or zsh and PowerShell examples, and the Windows line above in Limits.
- Step 6: `.github/workflows/validate.yml` runs `node --test` and `node scripts/validate.mjs` (no `--release`) on a matrix of `ubuntu-latest`, `macos-latest` and `windows-latest` with Node 20 and Node 22, with action versions checked first. Node 20 and 22 ran on ubuntu, macos and windows and passed; Node 18 is not tested and not supported (`engines` is `>=20`).
- Step 7 (done): `node scripts/selftest.mjs [--release]` clones the repo into a temp folder, runs the validator and the unit tests there, checks a dry run and a copy-only install, the expected files, the launchers, the board rules and the commit messages. `--release` adds the noreply-identity check and `validate.mjs --release`. It makes no network call and installs nothing. It tests the last commit, not uncommitted changes.

## For Step 3a

- [x] The installer creates `.agentic-team/briefs/` and `.agentic-team/plans/`, creates `drafts/` only with `marketing-specialist`, and installs `shared/agent-rules.md` (now covered by `test/install.test.mjs`).
- [ ] `affaan-m/ecc@dmux-workflows` exists at `skills/dmux-workflows` (canonical) and as copies under `.agents/skills/` and `docs/*/skills/`; which copy `npx skills add` picks is untested until one approved live install.

## Known validator limits

- [ ] The unfilled-placeholder check in `scripts/validate.mjs` reads its list from `templates/agent/agent.md` (angle-bracket placeholders such as `<step>` and `<situations>`, the "One sentence" lines, whole-line notes in parentheses, and the Bash swap note). A finished agent that uses one of those exact tokens on purpose, for example the literal text `<step>`, fails too and must be reworded. Five tokens are allowed because finished agents use them: `<role>`, `<id>`, `<rule>`, `<what happened>`, `<one line>`.

## README (Step 5a)

- [x] One demo run recorded (2026-12-02): [demo-run.md](demo-run.md), linked from the README. One toy task, run once.
- [x] Demo run 2 (2026-12-02, [demo-run-2.md](demo-run-2.md)): the marketing hand-off happened once; `marketing-specialist` wrote only to `drafts/` and used only the facts in its brief, and QA reviewed the copy.
- [x] A small team-vs-single comparison and a planted-bug QA test (2026-12-02, [comparison.md](comparison.md)): 3 tasks, one run per cell; both arms passed every hidden test.

## Community files and CI (Step 6)

- [x] `.github/workflows/validate.yml` is configured (ubuntu, macos and windows with Node 20 and 22; actions pinned to `actions/checkout` v7.0.1 `3d3c42e5aac5ba805825da76410c181273ba90b1` and `actions/setup-node` v7.1.0 `949feb2413d6458794dcd2491c4babbbce0c15c1`, checked 2026-12-01 with the GitHub tags API and `git ls-remote`). It has run on GitHub: ubuntu, macos and windows pass on Node 20 and 22 (see the Windows CI item above).
- [ ] The workflow was not linted with `actionlint` (not installed). The YAML files parse with Ruby's YAML loader, and the validator checks their shape and the workflow's rules.
- [x] `CODE_OF_CONDUCT.md` added (2026-12-02, maintainer approved): original text, reports through a `Conduct report` issue with no details.

## The maintainer does personally

- [x] Commit `864356c` (a LICENSE edit made in the GitHub web editor) carries the maintainer's personal author email and GitHub's committer identity. It is already public, so the history is not rewritten (decision 2026-12-02). The release identity check allow-lists exactly that full SHA in `scripts/validate.mjs` (`IDENTITY_ALLOWED_SHAS`); every other commit must still use the noreply identity. Since changes reach main through pull requests (decision 2026-12-02), GitHub's merge commits are allowed too, but only merge commits (two or more parents) whose committer is GitHub's `noreply` address and whose author email is the noreply one; any other pair fails. The maintainer was told to turn on "Keep my email addresses private" in GitHub's email settings before editing on the web again.
- [x] Commit `5f0e503` (PR #9, the Antigravity live-test doc) has a hand-typed display name instead of the noreply account name, with the correct noreply email. It is on main, so it is not rewritten: allowed by the maintainer on 2026-12-07, and its full SHA is the second entry in `IDENTITY_ALLOWED_SHAS`. Commit with the repo's configured identity, never a hand-typed `--author`.

- [x] Push the repository.
- [ ] Set the repository description and topics.
- [ ] Upload `docs/social-preview.png` as the social preview (Settings > General > Social preview).
- [ ] Enable private vulnerability reporting (SECURITY.md points to it).
- [x] `windows-latest` passed on Node 20 and 22 (run 46751488743); the README Limits line and the Windows items above are updated.
- [x] Approve the demo run (Step 5b): run on 2026-12-02, see [demo-run.md](demo-run.md).
- [ ] Record a GIF of a real run (after Step 5b).
- [ ] Approve and run one live skill install test.
- [x] Decide whether to add a code of conduct (approved 2026-12-02).
- [ ] Decide whether to publish through a plugin marketplace.
