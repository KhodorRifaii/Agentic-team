> Format example, not real output. It shows the shape of a status report draft from `project-manager`. It is a draft for the human; the agent sends it to no one.

# Status draft: week of 2026-01-12

**Status:** DONE (draft written to `.agentic-team/plans/status-2026-01-12.md`)

## Summary

- The `/health` endpoint is built (T3); QA asked for two fixes (empty body without `PORT`, wrong route name in the README).
- The changelog note is drafted (T4) and waits for the QA verdict on T3.
- No new dependencies were added (decision D2).

## Blocked

- T4 (changelog note): blocked until T3 is READY.

## Questions

1. Should the changelog note go out with this week's release or the next one? Suggested: next one, after QA.

Board row: | T5 | project-manager | done | weekly status draft written; T4 blocked on T3 | 2026-01-16 |
