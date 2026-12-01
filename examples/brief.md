> Format example, not real output. It shows the shape of a brief from `shared/brief-template.md`.

# Brief

- **Id:** T3
- **To:** ai-engineer
- **Goal:** A `/health` endpoint in the API returns `{"status":"ok"}` with HTTP 200.
- **Context:** The API is in `src/server.js` (Express). There are no tests for routes yet. Decision D2 in `decisions.md`: no new dependencies.
- **Done means:**
  1. `GET /health` returns 200 and the JSON body above.
  2. One test covers it and passes with `npm test`.
  3. The README has one line on how to call it.
- **Limits:** Touch only `src/server.js`, `test/` and `README.md`. No new packages. Approval rules in `.agentic-team/shared/approvals.md` apply.
- **Output format:** Status, files changed, the test command and its last line, then the `Board row:` line. At most 15 lines.
- **Skills:** test-driven-development (the work must still be possible without it).
