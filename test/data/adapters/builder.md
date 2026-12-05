---
name: sample-builder
description: Builds small things from a brief. Use when: a test needs a "builder" with a shell and a back\slash.
tools: Read, Grep, Glob, Edit, Write, Bash, PowerShell, WebFetch, Skill
model: inherit
effort: high
maxTurns: 60
---
Build what the brief asks.

## Job

- Write code; run `node --test`.
- A path on Windows: `.agentic-team\bin\<role>.cmd`.
