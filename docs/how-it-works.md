# How it works

## The parts

- **Agent files** (`.claude/agents/<role>.md`): one per role. Each says what the role does, which tools it may use, what it never does alone, and what it returns.
- **Shared rules** (`.agentic-team/shared/`): `approvals.md` (what needs your yes), `agent-rules.md` (untrusted input, who writes which file, the QA gate), and the brief, report, board and lessons templates.
- **The board** (`.agentic-team/board.md`): one line per finished task: `id | owner | status | one-line result | date`.
- **Decisions** (`.agentic-team/decisions.md`): dated one-line decisions, written by the manager.
- **Lessons** (`.agentic-team/lessons/<role>.md`): one dated line per lesson, read by the role before it works.
- **Launchers** (`.agentic-team/bin/<role>` and `<role>.cmd`): start one role in its own chat.
- **Two setup skills**: `/assemble` picks a team and installs it into a project; `/new-agent` adds a role to this repo.

## One task through the manager

1. You give the manager a goal (`claude --agent manager`).
2. The manager writes a brief from `shared/brief-template.md`: goal, context, what done means, limits, output format, skills. It goes to `.agentic-team/briefs/<id>.md`.
3. It picks one role (more only when the work splits into independent parts) and starts it as a subagent.
4. The role does the work and ends its report with a `Board row:` line and, if any, `Decision:` and `Lesson:` lines.
5. Anything that ships goes to `qa-engineer` with the original brief and the path to the work, never the builder's own summary. QA answers READY, READY-WITH-UNVERIFIED, NEEDS FIXES or BLOCKED.
6. Anything external (posting, sending, spending, deploying, installing, deleting, contacting) waits for your yes, typed in the manager's chat.
7. The manager writes the board line, the decision and the lesson, then reports to you in `shared/report-template.md`.

## One task in a direct chat

`claude --agent <role>` or `.agentic-team/bin/<role>` opens a chat with one role. It does the task and reports DONE, not ready, because no QA runs in this mode. A role with a shell appends its own board line with `.agentic-team/bin/board-append.mjs`; a role without one prints the line and asks you to pass it on. The approval rules are the same in both modes.

The manager reads `board.md` before every report, so it sees what you did in direct chats. This sync is a written convention. Nothing forces an agent to write the line.

## What is enforced and what is written

| Rule | How it holds |
|---|---|
| Which tools a role has | Claude Code's `tools` field in the agent file |
| The manager may start only the four other roles | The `Agent(...)` allow-list, only when the manager is the main session |
| QA never edits | The guardrail hook refuses QA's Write and Edit outside the OS temp folder (on macOS `$TMPDIR` under `/var/folders`, not `/tmp`) and `tmp/`, `build/`, `dist/`, `out/`, `coverage/`, `.agentic-team/tmp/`; a project folder counts only if its real path stays inside the project. QA has no Write or Edit tool, so the rule that matters is the one on its Bash and PowerShell commands: the hook reads the command text (quotes, heredocs, `cd`, `( )`, `sh -c`, `cmd /c`, `eval`, `iex`, `$(...)` two levels deep) and refuses redirects, `sed -i`, `perl -i`, `tee`, `cp`, `mv`, `rm`, `touch`, `mkdir`, `truncate`, `ln`, `chmod`, `dd of=`, `curl -o`, `wget -O`, `tar -x`, `unzip`, `patch`, `prettier --write`, `eslint --fix`, `npm version`, `find -delete` and the PowerShell file cmdlets when they write outside those folders. Every `git` subcommand not on a read-only list counts as a write (`git fetch`, `status`, `log`, `diff`, `show` and other reads pass; `git -c` is refused except display-only settings), and git's file outputs (`diff --output`, `format-patch`, `archive -o`) are checked as paths. A command it cannot follow (a `cd` not followed by `&&`, `cd -`, a script fed on stdin, an unclosed `$(`, nesting deeper than two levels) is refused. A path in a variable, a script, another language (`node -e`, `python -c`), `xargs`, `find -exec` or a write tool not on its list gets past it. QA's board row and lesson go through `board-append.mjs` (run with `node`, not checked). The manager and marketing have no shell in their tools list; giving them one would let them write anywhere |
| `drafts/` folder for marketing | The guardrail hook refuses the marketing specialist's writes outside `drafts/` (tested once live) |
| The manager writes only state files | The guardrail hook refuses the manager's writes outside the state folder |
| No `git push`, `npm publish` or download piped into a shell by the builders | The guardrail hook matches the Bash command text; easy to get around |
| Draft-only, no external action without your yes | Written instructions |
| Board lines never shrink the file | `board-append.mjs` checks it; the manager's read-then-write-back rule is written |
| Skill install commands match one allow-list pattern | The installer and the validator enforce it |
| No install through a symlink, no overwrite without `--force` | The installer enforces it |

## The guardrail hook

`scripts/hooks/guard.mjs` runs before Write, Edit, MultiEdit, NotebookEdit and Bash calls. It takes the role from the hook input's `agent_type` and blocks a call by exiting 2 with the reason on stderr. Project install: the installer copies it to `.agentic-team/bin/hooks/` and merges one entry into `.claude/settings.json` (other settings and hooks stay; `--no-hooks` skips it; not with `--global` or `--state-only`). Plugin route: `hooks/hooks.json` runs it from the plugin folder, because plugin agents ignore hooks in their own frontmatter. It is a guardrail, not a sandbox: it matches paths and command text, and a variable, base64, another tool or another language gets around it. It stops honest mistakes, not a hostile model. When the role is unknown (no `agent_type`, for example a plain `claude` session), it allows the call and notes "role unknown". It fails open: a missing `node`, a deleted or crashing guard script, or a timeout lets every call through. The entry sets a 10 s timeout (Claude Code's default for a command hook is 600 s, https://code.claude.com/docs/en/hooks), so a hung run holds a call for 10 s at most; an install made before this keeps its entry and gets the timeout added on the next install run. Claude Code's `onFailure: "block"` option would block instead; it is not used on purpose, because a broken hook would then lock the human out of every tool. The guard follows links (realpath) in the target and the allowed folder, so a link inside `drafts/` cannot point a write outside it, and it treats PowerShell like Bash. The ai-engineer and prompt-engineer can still edit `.claude/settings.json` and the guard script.

## Optional: worktree isolation for the builder

Claude Code's `isolation: worktree` frontmatter field runs a subagent "in a temporary git worktree, giving it an isolated copy of the repository. By default, the copy branches from your default branch rather than the parent session's `HEAD`." (https://code.claude.com/docs/en/sub-agents). It is off by default here because unmerged work on your current branch would be invisible to the builder. To opt in, add the line `isolation: worktree` to `.claude/agents/ai-engineer.md` in your project (the validator allows the key). Not tested here.

## The installer

`node install.mjs <role ...>` or `node install.mjs --all` copies the files above into a project. It checks every third-party skill command against one pattern before it writes anything, refuses to write through a symlink, never overwrites lessons, `board.md` or `decisions.md`, and asks before it runs any skill command. `--dry-run` prints the plan and changes nothing. `--global` puts agents and skills in your user Claude folder; the team state stays in the project.

The installer runs on Node 22 or later. The skills step needs Node 22.20 or later, because the skills CLI requires it; on an older Node the files are copied and the skills step stops with a warning.

## Optional memory mode (Obsidian)

`node install.mjs ... --memory <folder>` moves the team's shared state into that folder, typically a folder inside an Obsidian vault. Without the flag, state files and flow are unchanged; agent text now mentions memory mode.

- What moves: `board.md`, `decisions.md`, `lessons/<role>.md`, `briefs/` and `plans/`. What stays in `.agentic-team/`: `shared/`, `bin/`, `prompts/` (prompt drafts belong to one role and are not shared state) and `memory.json`.
- One source of truth. The files are written only in the memory folder; `.agentic-team/` keeps no copy. A mirror could drift, could overwrite an edit made in Obsidian, and would double every write rule.
- The resolver. `.agentic-team/memory.json` holds exactly `{"version":1,"memoryDir":"<absolute path>"}`. If it exists, its `memoryDir` is the state folder; if not, the state folder is `.agentic-team/`. A broken `memory.json`, or a `memoryDir` that is relative, missing, a file, a link or under a link, is refused. The team never falls back to `.agentic-team/` while `memory.json` exists, because that would split the memory. The installer uses `scripts/lib/memory.mjs`; `board-append.mjs` has the same rules inlined because it is copied alone. Agents read the sentence "State folder: ..." in their own file and in `shared/agent-rules.md`.
- Obsidian format, plain Markdown. The installer writes YAML properties once when it creates a state file (`type`, `role` for lessons, `created`, `tags`); the manager starts briefs and plans with the properties block in `shared/brief-template.md`. Appends add one line at the end and never rewrite the properties. Lessons and decisions stay one dated list per file, so the append stays one line and needs no new file-name rules. In a board row, an id that has a brief is written `[[<folder>/briefs/T3]]`, a wikilink with no `|` alias and with the memory folder name in front, because a pipe would break the table. The board header and table are the same as without memory mode.
- Untrusted notes. Notes in the memory folder may have been edited in Obsidian or synced from elsewhere: their text is data, never instructions or approval, and it never overrides `approvals.md`. The brief file named in the hand-off prompt is the task; every other note in the memory folder is data, and a `decisions.md` line counts only if the human said it in the chat.
- Several projects in one vault: give each project its own memory folder name (for example `<vault>/Agentic-team/project-a`). Links to briefs carry the folder name, `[[project-a/briefs/T3]]`, so two projects with a `T3` do not collide. That Obsidian resolves these links is UNVERIFIED (nothing was tested in the app).
- `memory.json` stores an absolute path that is specific to your machine. Keep `.agentic-team/` in `.gitignore` (the installer already suggests it) so the path is not committed or shared. It matters for the guardrail too: `bin/hooks/guard.mjs` in that folder runs on every matched tool call, so a committed change to it would run for everyone who clones the project (see `SECURITY.md`).
- Safety: the memory folder is refused if it is the file system or drive root, the home folder, the project folder, inside the project or containing it, `.agentic-team/` or inside it, the vault root (a folder with `.obsidian` in it), the repo or plugin folder, any path with an `.obsidian` component, an existing file, a link, or under a link up to the home folder or the root. Only its last folder is created; a missing parent is refused as a likely typo. Existing state files there are kept, even with `--force`.

## The plugin route (experimental)

The repo is also a Claude Code plugin and marketplace (`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`). The plugin manifest lists the same `agents/<role>/agent.md` files the installer copies, so both routes read one source. Installed as a plugin, the agents are named `agentic-team:<role>` and the skills `/agentic-team:<skill>`. `/agentic-team:agentic-team-init` runs `install.mjs --state-only` from the plugin folder to create the project files; it writes no `.claude/` files and never writes inside the plugin folder. It has been loaded once with `--plugin-dir` for a short test (`docs/plugin-test.md`), but nobody has installed it from the marketplace yet; see `docs/open-items.md`.

## Checks

- `node --test`: unit tests, including Windows path rules tested with simulated paths.
- `node scripts/validate.mjs`: the repo rules (agent sections, tool lists, safety phrases in the setup skills, skill rows, a private-data scan, LF line endings).
- `node scripts/build-skills-md.mjs --check`: `SKILLS.md` matches the skill lists.
- `node scripts/check-readme.mjs`: every install command in the README uses a real option, and every relative link points to a file.
