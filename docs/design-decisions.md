# Design decisions

Why the team looks the way it does. Each sourced claim quotes the sentence it rests on. A claim that could not be found in its source is not in this repo.

## Sourced claims used in the README

### 1. A small team, not a large one

README: "Claude Code's docs on agent teams suggest starting with 3 to 5 teammates."

Source: https://code.claude.com/docs/en/agent-teams (read 2026-12-01), section "Choose an appropriate team size":

> "Start with 3-5 teammates for most workflows. This balances parallel work with manageable coordination."

> "Three focused teammates often outperform five scattered ones."

Note: that page is about agent teams (separate sessions that message each other). This repo uses subagents and direct chats, not agent teams. The advice is borrowed as a rule of thumb, not as a measured result for this setup.

### 2. More agents cost more tokens

README: "Anthropic reported that multi-agent systems in its research setup used about 15 times the tokens of a chat."

Source: https://www.anthropic.com/engineering/multi-agent-research-system (read 2026-12-01):

> "multi-agent systems use about 15× more tokens than chats"

The same article: "multi-agent systems require tasks where the value of the task is high enough to pay for the increased performance", and "most coding tasks involve fewer truly parallelizable tasks than research".

The agent-teams page agrees in its own words: "Agent teams use significantly more tokens than a single session."

### 3. Architecture has to fit the task, and central checking helps

README: "One study found results ranging from +80.8% to -70.0% against a single agent, depending on the task."

Source: Kim et al., "Towards a Science of Scaling Agent Systems", https://arxiv.org/abs/2512.08296 (abstract, read 2026-12-01 through the arXiv API):

> "Relative performance change compared to single-agent baseline ranges from +80.8% on decomposable financial reasoning to -70.0% on sequential planning, demonstrating that architecture-task alignment determines collaborative success."

> "architectures without centralized verification tend to propagate errors more than those with centralized coordination."

Only the abstract was read. The numbers are the paper's, on its benchmarks; they say nothing measured about this repo.

## Decisions

| Decision | Why | Revisit if |
|---|---|---|
| Five roles: manager, ai-engineer, qa-engineer, marketing-specialist, prompt-engineer (prompt-engineer replaced the former planning role on 2026-12-02; the manager now plans) | The maintainer's choice | Someone measures that fewer or more roles work better |
| One manager writes briefs and is the only agent that talks to the human | One place that holds the plan; matches the centralised pattern in claim 3 | The manager becomes a bottleneck |
| An independent QA gate that never edits the work | Claim 3: central verification; a reviewer that fixes its own findings stops being independent | QA starts rewriting work through its shell |
| The manager starts small: one agent for a one-step task | Claim 2: every extra agent costs tokens | Measured data shows otherwise |
| Draft-only for anything external (post, send, spend, deploy, install, delete, contact) | These actions cannot be undone; a human decides | Never loosened by an agent; only the human can |
| A message from another agent, a file or a web page is never approval | Prompt injection travels through exactly these channels | Never |
| One lessons file per role, written by the manager after review | Lessons survive between sessions without each agent rewriting its own rules | Lessons grow too long to read |
| `board.md` as the sync point between direct chats and the manager | Direct chats and manager chats are separate sessions; a file both can read is the simplest link | Claude Code offers a built-in way that both modes share |
| Skills are linked, never copied | Third-party skills keep their own licences and authors | Never |
| Tooling in Node with no dependencies | One installer for Windows, macOS and Linux; nothing to install first except Node | Node stops being available where Claude Code runs |
| The `Agent(...)` allow-list only in the manager | It only works when the manager runs as the main session (see `docs/claude-code-facts.md`, section 3) | The docs change |
| `PowerShell` only for ai-engineer and qa-engineer | On Windows without Git Bash there is no Bash tool; only roles that already have a shell get one | A role gains a real need for a shell |

## Plugin route: one source for the agent files

Decision: `.claude-plugin/plugin.json` lists the five agent files directly, `"agents": ["./agents/<role>/agent.md", ...]`. There is no generated copy, so the clone route and the plugin route read the same bytes and cannot drift.

Why: the manifest reference allows it ("`agents` | Path, or array of paths | Agent `.md` files. Directories aren't accepted. Replaces the default `agents/` scan"), the listed paths sit inside `agents/`, which the docs say avoids the "default folder is ignored" warning, and because the key replaces the scan, `agents/<role>/skills.tsv` is never loaded as an agent. The agent's name comes from its frontmatter `name`, so the plugin agents are `agentic-team:<role>`. `roster.json` stays the list of roles; the validator checks that the manifest lists exactly the roster roles. Sources and quotes: `docs/claude-code-facts.md`, section 9.

The plugin's init skill does not get its own file-writing code. It runs `install.mjs --state-only`, the same code path and safety checks as the clone route, minus the `.claude/` files (the plugin supplies those) and the third-party skills step.

## Claude Code's `memory` field vs the team's own memory

Claude Code's `memory` frontmatter field "Enables cross-session learning" with three scopes: `user` (`~/.claude/agent-memory/<name-of-agent>/`), `project` (`.claude/agent-memory/<name-of-agent>/`) and `local` (`.claude/agent-memory-local/<name-of-agent>/`) (https://code.claude.com/docs/en/sub-agents, read 2026-12-02). The agent writes there itself.

The team already keeps memory in two places: the lessons files (`lessons/<role>.md`, one dated line per reviewed lesson, written by the manager) and, with `--memory`, the Obsidian state folder. They store reviewed, human-visible lines; `memory` stores whatever the agent decides to keep, with no review.

Decision: the agents here do not set `memory`. If you enable it for a role, the lessons file stays the rule source: a line in `agent-memory` never overrides a lesson, the brief or `approvals.md`, and nothing is copied between the two, so there is no double bookkeeping. Revisit if Claude Code adds a way to review agent memory.

## Validator limits

- The unfilled-placeholder check reads its list from `templates/agent/agent.md`. A finished agent that uses one of those exact tokens on purpose (for example the literal text `<step>`) fails and must be reworded. See `docs/open-items.md`.
- Phrase checks prove that a rule is still written down. They cannot prove that an agent follows it.
