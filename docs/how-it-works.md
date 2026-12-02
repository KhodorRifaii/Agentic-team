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
| QA never edits | Written. QA has Bash and PowerShell, which can change files |
| Draft-only, `drafts/` folder, no external action without your yes | Written instructions |
| Board lines never shrink the file | `board-append.mjs` checks it; the manager's read-then-write-back rule is written |
| Skill install commands match one allow-list pattern | The installer and the validator enforce it |
| No install through a symlink, no overwrite without `--force` | The installer enforces it |

## The installer

`node install.mjs <role ...>` or `node install.mjs --all` copies the files above into a project. It checks every third-party skill command against one pattern before it writes anything, refuses to write through a symlink, never overwrites lessons, `board.md` or `decisions.md`, and asks before it runs any skill command. `--dry-run` prints the plan and changes nothing. `--global` puts agents and skills in your user Claude folder; the team state stays in the project.

The installer runs on Node 20 or later. The skills step needs Node 22.20 or later, because the skills CLI requires it; on an older Node the files are copied and the skills step stops with a warning.

## The plugin route (experimental)

The repo is also a Claude Code plugin and marketplace (`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`). The plugin manifest lists the same `agents/<role>/agent.md` files the installer copies, so both routes read one source. Installed as a plugin, the agents are named `agentic-team:<role>` and the skills `/agentic-team:<skill>`. `/agentic-team:agentic-team-init` runs `install.mjs --state-only` from the plugin folder to create the project files; it writes no `.claude/` files and never writes inside the plugin folder. It has been loaded once with `--plugin-dir` for a short test (`docs/plugin-test.md`), but nobody has installed it from the marketplace yet; see `docs/open-items.md`.

## Checks

- `node --test`: unit tests, including Windows path rules tested with simulated paths.
- `node scripts/validate.mjs`: the repo rules (agent sections, tool lists, safety phrases in the setup skills, skill rows, a private-data scan, LF line endings).
- `node scripts/build-skills-md.mjs --check`: `SKILLS.md` matches the skill lists.
- `node scripts/check-readme.mjs`: every install command in the README uses a real option, and every relative link points to a file.
