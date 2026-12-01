> Format example, not real output. It shows the shape of an `ai-engineer` report when it runs as a subagent.

# Report for T3

- **Status:** DONE
- **Files changed:** `src/server.js`, `test/health.test.js`, `README.md`
- **How to run:**
  ```sh
  npm test
  curl -i localhost:3000/health
  ```
- **What I checked:** `npm test` passes (1 new test); `GET /health` returns 200 with `{"status":"ok"}` when `PORT` is set.
- **Unverified:** the response when the server starts without `PORT`; behaviour behind a proxy.

Board row: | T3 | ai-engineer | done | health endpoint and test added; waiting for QA | 2026-01-15 |
Lesson: 2026-01-15: run the server once without PORT before handing off (why: the empty-body case was found by QA, not by me)
