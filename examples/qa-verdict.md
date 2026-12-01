> Format example, not real output. It shows the shape of a `qa-engineer` verdict for brief T3, in the agent's own output format.

Verdict: NEEDS FIXES

Findings (worst first):

1. MAJOR. Empty body without `PORT`: `curl -i localhost:3000/health` shows `Content-Length: 0`. Fix: send the JSON before any early return.
2. MINOR. The README calls the route `/healthz`. Fix: rename it to `/health`.

Checks:

| Check | Result |
|---|---|
| Endpoint returns 200 | WORKS |
| Body is `{"status":"ok"}` | BREAKS (finding 1) |
| `npm test` passes | WORKS |
| README line | BREAKS (finding 2) |
| No new dependencies | WORKS |
| Behaviour behind a proxy | UNVERIFIED (no proxy available) |

Board row: | T3 | qa-engineer | needs-fixes | health endpoint body missing without PORT; README route name wrong | 2026-01-15 |
