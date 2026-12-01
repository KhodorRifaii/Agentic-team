> Format example, not real output. It shows the shape of a draft from `marketing-specialist`. Drafts live in `drafts/`; nothing is posted, sent or published by the agent.

# Draft: launch post for the health endpoint

**Status:** DRAFT. Needs the human's yes before anyone posts it.
**Channel:** the project's changelog page.

## Copy

The API now has a `/health` endpoint. Point your uptime checker at it and get a plain `{"status":"ok"}` back when the service is up.

## Claims and sources

| Claim | Source |
|---|---|
| The endpoint returns `{"status":"ok"}` | `test/health.test.js` (QA verdict for T3) |
| Works with any uptime checker | UNVERIFIED: tested only with `curl` |

## Before posting

- [ ] QA verdict READY on the copy and claims.
- [ ] The human approves the text and the channel.
