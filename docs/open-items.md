# Open items

Things that are unverified or that only the maintainer can do. Each is checked off when done.

## Unverified

- [ ] Live `claude --max-turns` check in a headless run (documented, not yet run; planned for the headless runs in Step 4).
- [ ] `claude --agent <role>` starts each of the five roles with its own tools (live check; all five now list `Skill` in `tools`).
- [ ] The manager continues a subagent with `SendMessage` end to end.
- [ ] Agent behaviour is untested live: no eval set yet (does a subagent really return Board row lines, does QA ignore a builder's self-report, does the manager write the board without shrinking it).
- [ ] Live install of a third-party skill with `install.sh`.

## For Step 3a

- [x] `install.sh` creates `.agentic-team/briefs/` and `.agentic-team/plans/`, creates `drafts/` only with `marketing-specialist`, and installs `shared/agent-rules.md`.
- [ ] shellcheck is not installed, so `install.sh` and `scripts/*.sh` are checked with `bash -n` only.

## The maintainer does personally

- [ ] Push the repository.
- [ ] Set the repository description and topics.
- [ ] Enable private vulnerability reporting.
- [ ] Record a GIF of a real run.
- [ ] Approve and run one live skill install test.
- [ ] Decide whether to add a code of conduct.
- [ ] Decide whether to publish through a plugin marketplace.
