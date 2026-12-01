# Open items

Step 4 note: the two setup skills (`/assemble`, `/new-agent`) loaded in one headless run each. The parts listed below as unverified were checked only by hand in scratch copies. They are NOT claimed as tested end to end.

Things that are unverified or that only the maintainer can do. Each is checked off when done.

## Unverified

- [ ] `claude --agent <role>` starts each of the five roles with its own tools (live check; all five now list `Skill` in `tools`).
- [ ] The manager continues a subagent with `SendMessage` end to end.
- [ ] Agent behaviour is untested live: no eval set yet (does a subagent really return Board row lines, does QA ignore a builder's self-report, does the manager write the board without shrinking it).
- [ ] `/new-agent` with the Write-based roster step, run headless. The first headless run created a valid agent file but its roster edit was refused (Edit was not allowed). The roster entry, `build-skills-md.sh` and `validate.sh` were then done by hand in a scratch copy. The fixed skill text, including the role-name rule, has not been run.
- [ ] `/assemble` real install after a yes, and the CLAUDE.md block write, run headless. The one headless run loaded the skill and printed the dry-run plan, then stopped for the yes. The block-writing snippet was later rewritten (symlink refusal, stop on malformed or duplicate markers, block path through ENVIRON) and run by hand in scratch folders only: twice on a fresh file (one start marker), and once each on start-without-end, end-without-start, end-before-start, two blocks, a symlinked CLAUDE.md, a CLAUDE.md directory and a block path with a backslash and a space. The rewritten text has not been run headless.
- [ ] `--max-turns` cap enforcement. The flag is documented and was accepted by `claude -p --max-turns 3`, but the cap was never reached, so enforcement is not shown.
- [ ] Live install of a third-party skill with `install.sh`.

## For Step 3a

- [x] `install.sh` creates `.agentic-team/briefs/` and `.agentic-team/plans/`, creates `drafts/` only with `marketing-specialist`, and installs `shared/agent-rules.md`.
- [x] `shellcheck install.sh scripts/*.sh` (0.11.0) is clean. Plan: run it in `scripts/selftest.sh` (Step 7, skipped with a notice if shellcheck is absent) and as a CI step in the workflow (Step 6).
- [ ] `affaan-m/ecc@dmux-workflows` exists at `skills/dmux-workflows` (canonical) and as copies under `.agents/skills/` and `docs/*/skills/`; which copy `npx skills add` picks is untested until one approved live install.

## Known validator limits

- [ ] The unfilled-placeholder check in `scripts/validate.sh` reads its list from `templates/agent/agent.md` (angle-bracket placeholders such as `<step>` and `<situations>`, the "One sentence" lines, whole-line notes in parentheses, and the Bash swap note). A finished agent that uses one of those exact tokens on purpose, for example the literal text `<step>`, fails too and must be reworded. Five tokens are allowed because finished agents use them: `<role>`, `<id>`, `<rule>`, `<what happened>`, `<one line>`.

## The maintainer does personally

- [ ] Push the repository.
- [ ] Set the repository description and topics.
- [ ] Enable private vulnerability reporting.
- [ ] Record a GIF of a real run.
- [ ] Approve and run one live skill install test.
- [ ] Decide whether to add a code of conduct.
- [ ] Decide whether to publish through a plugin marketplace.
