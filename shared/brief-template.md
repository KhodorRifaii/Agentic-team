# Brief

- **Id:** <short id, for example T3>
- **To:** <role>
- **Goal:** <one or two sentences: what should exist or be true when this is done>
- **Context:** <what the agent cannot see: files, decisions, constraints, prior work>
- **Done means:** <checks someone else can run or read; numbered>
- **Limits:** <what not to touch; approval rules from `.agentic-team/shared/approvals.md` apply>
- **Output format:** <exact shape and length cap of the reply>
- **Skills:** <names of skills that fit; the agent must still work without them>
- **Model:** <alias passed to the Agent tool, and a one-line reason by job; or `default` for the role's own model>

Memory mode only (`.agentic-team/memory.json` exists): start the brief file with this properties block, filled in, before `# Brief`. Plans start with the same block with `type: plan` and without `to`.

```yaml
---
type: brief
id: <id>
to: <role>
status: open
date: <YYYY-MM-DD>
created: <YYYY-MM-DD>
tags:
  - agentic-team
  - brief
---
```
