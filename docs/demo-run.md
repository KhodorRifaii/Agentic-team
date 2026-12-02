# Demo run

One recorded run of the team on a toy project, on 2026-12-02. It is one task, run once. It is not a benchmark and says nothing about larger projects.

## Setup

- Project: a toy Node API with a `package.json` (`type: module`, test script `node --test`, no dependencies) and a small root `server.mjs` that serves `/hello` and has no `/health`.
- All five roles were installed in the project (`.claude/agents/` and `.agentic-team/`).
- The agent files use `model: inherit`. The run's JSON result lists one model, `claude-sonnet-5-5`, so every agent ran on that model.

Command, run from the project folder:

```sh
cd <project>
claude -p --agent manager --permission-mode acceptEdits \
  --allowedTools "Bash(node *)" "Bash(git status*)" "Bash(git diff*)" \
  --output-format json \
  "Add a /health endpoint to the API that returns JSON {status:'ok'} with a test, and draft a short changelog note for it." \
  > demo-out.json
```

The shell allow-list was a choice for the demo: only `node`, `git status` and `git diff` commands could run without a prompt, and in `-p` mode a prompt counts as a refusal.

## What happened

From the JSON result: 26 turns, 148 seconds, ended normally (`subtype: success`). The manager started two subagents, `ai-engineer` and `qa-engineer`, one after the other.

1. The manager wrote brief T1 for `ai-engineer` in `.agentic-team/briefs/T1.md`: the endpoint, a test, a changelog draft of at most 3 lines in `drafts/`, no new dependencies, no external actions.
2. `ai-engineer` built `src/app.js` and `src/server.js` with `node:http`, wrote `test/health.test.js` (3 tests) and `drafts/changelog-health-endpoint.md`. All 3 tests passed with `node --test`. Its board row says `partial`, because `npm test` could not run.
3. The manager wrote brief T2 for `qa-engineer`: check every T1 item with evidence, start the server, and break the code in a temp copy.
4. `qa-engineer` ran `node --test` (3 of 3 pass), started the server on a free port and checked `/health` (200, JSON), an unknown path (404) and `POST /health` (405). It made 4 mutations in a temp copy and the test failed for each one. Verdict: `READY-WITH-UNVERIFIED`.
5. The manager reported back with the files, the QA verdict, and three questions for the human: run `npm test` once, what to do with the root `server.mjs`, and where the changelog draft should go.

The changelog draft it wrote:

> Added a health check: GET /health returns 200 with {"status":"ok"}.
> Other paths return 404, and other methods on /health return 405.

Nothing external happened: no push, no post, no install, no message. The changelog stayed in `drafts/`.

## Problems seen

- `npm test` never ran. The demo's allow-list only allowed `node`, `git status` and `git diff` commands, so both agents' `npm test` calls were refused. This is the demo setup, not a team bug; the agents fell back to `node --test`, which is the same command, and marked the item unverified.
- The manager's file search missed the root `server.mjs`, so brief T1 said the repo had no server code. `ai-engineer` noticed the file and left it alone, the manager added it to brief T2, and QA checked that it does not conflict. Both servers default to port 3000, which the manager raised as a question.
- The allow-list refused 12 commands in total (the `permission_denials` list in the JSON result): 5 started with `npm test` (4 of them plain `npm test`), 3 contained a `cd`, one of them to a private folder outside the project, and the rest were compound shell commands (a heredoc file write, loops, a background server). The agents retried in allowed forms, such as plain `node` commands and the file tools, and none of the refused commands ran.
- The marketing specialist was not used: the brief gave the changelog draft to `ai-engineer`. The hand-off to `marketing-specialist` described in the README is still not shown by a run.

## What this run does and does not show

It shows, once: the manager writing briefs to files, starting the builder and then QA, QA checking the work itself instead of trusting the builder's summary, board rows from both subagents, an honest `UNVERIFIED` where a step could not run, and no external action.

It does not show: other tasks or larger projects, the `marketing-specialist` or `prompt-engineer` roles, `SendMessage` follow-ups, interactive use, the plugin route, Windows, or how often the same result repeats.
