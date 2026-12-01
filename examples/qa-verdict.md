> Format example, not real output. It shows the shape of a `qa-engineer` verdict.

# QA verdict for T3

**Verdict:** NEEDS FIXES

## Findings (worst first)

1. MAJOR. `GET /health` returns 200 with an empty body when the server starts without `PORT` set. Evidence: `curl -i localhost:3000/health` shows `Content-Length: 0`. Best fix: send the JSON body before any early return.
2. MINOR. The README line calls the route `/healthz`. Best fix: rename it to `/health` in the README.

## Checks

| Check | Result |
|---|---|
| Endpoint returns 200 | WORKS |
| Body is `{"status":"ok"}` | BREAKS (finding 1) |
| `npm test` passes | WORKS |
| README line | BREAKS (finding 2) |
| No new dependencies | WORKS |
| Behaviour behind a proxy | UNVERIFIED (no proxy available) |

Board row: | T3 | qa-engineer | needs-fixes | health endpoint body missing without PORT; README route name wrong | 2026-01-15 |
