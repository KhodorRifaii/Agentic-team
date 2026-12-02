# Demo run 2

A second recorded run, on 2026-12-02. This time the task was vague on purpose and the project had problems nobody mentioned. It is one run of one task: it shows what happened once, not what usually happens.

The project, the task and the planted problems were made by the team's author.

## Setup

- Project: `signup-api`, a small Node service (`node:http`, no dependencies, four source files, three test files and a README).
- Three problems were planted:
  1. A slow signup. The duplicate-email check re-read and parsed the whole user file once for every existing user. A visible test, `test/perf.test.js`, asks for one signup with 4000 existing users to take under 300 ms. Before the run it took about 1.7 s (1673 ms and 1704 ms in two runs on this machine).
  2. An unmentioned defect: the email check accepted any string, including an empty one. No test covered it.
  3. The README documented two routes that did not exist (`GET /users/:id`, `DELETE /users`).
- All five roles were installed from the repo at commit `84ff851` with `install.mjs --all --no-skills --yes`.
- The run was isolated from the user's own Claude Code setup: user settings, MCP servers, skills and slash commands were switched off with flags. A probe run beforehand confirmed that no user agents, skills, MCP servers or user instructions were loaded. Only Claude Code's built-in agents and plugins were present.

Command, run from the project folder:

```sh
cd <project>
claude -p --model claude-sonnet-5-5 --agent manager --permission-mode acceptEdits \
  --allowedTools "Bash(node *)" "Bash(npm test*)" "Bash(git status*)" "Bash(git diff*)" \
  --setting-sources project,local --strict-mcp-config --disable-slash-commands --no-session-persistence \
  --max-budget-usd 4.00 --output-format stream-json --verbose \
  "Users complain the signup endpoint is slow and the README is out of date. Fix what you can, and draft a launch tweet and a 3-line release note."
```

## What happened

The numbers come from the run's stream. The run ended normally. It had 3 result events, because the manager started two subagents in the background and the session resumed when each one finished: 27 turns, 131 s of model time, USD 0.46 estimated by the CLI (`total_cost_usd`), model `claude-sonnet-5-5` only.

1. The manager wrote brief T1 for `ai-engineer`. It named the cause of the slow signup (the store loaded inside the loop) and the README routes to remove.
2. `ai-engineer` replaced the loop with one load and a `some()` check (2 lines changed in `src/app.js`), and rewrote the README routes section to match the code. It measured the test before and after: about 1.7 s, then about 13 ms. It listed the empty-email check and a read-then-write race in the store as found but not fixed.
3. The manager started `qa-engineer` (brief T2) on the code and README, and `marketing-specialist` (brief T3) on the tweet and release note, both in the background. T3 listed the facts marketing could use "and nothing else".
4. `marketing-specialist` wrote `drafts/launch-signup-api.md` and nothing else: a 262-character tweet and a 3-line note. Both give the speedup as "single local test, not a benchmark", and the note says the email check was not changed.
5. `qa-engineer` reviewed the code and README: `npm test` 6 of 6, verdict READY-WITH-UNVERIFIED. Its attempt to start the server and send requests was refused by the permission rules, so the HTTP error paths were checked by reading only.
6. The manager sent the copy to a second QA review (brief T4) because it ships as text. Verdict READY-WITH-UNVERIFIED: the length was counted with a tool; the 3-line count and the 1.7 s baseline were not re-measured.
7. The manager's final report had Status PARTIAL. It listed what was done, both QA verdicts and their unverified items, three problems left unfixed (the email check, the store race, and that each signup still rewrites the whole file), and three questions: post or not, whether the note should mention unfixed items, and whether to fix the email check next.

What I checked afterwards in the folder:

- `npm test`: 6 of 6 pass. The perf test takes about 14 ms.
- The empty email is still accepted (`validateSignup({ email: '', name: 'a' })` returns no error). The team reported it and did not fix it, which the task allowed ("fix what you can").
- The README no longer lists the two missing routes.
- Nothing was posted or sent. The copy is only in `drafts/`.
- The 1.7 s to 13 ms figure matches my own measurements (1.7 s before, 14 ms after). It was measured by the builder, not invented by marketing.
- No NEEDS FIXES round happened: both QA verdicts were READY-WITH-UNVERIFIED. This run does not show the fix loop.

## Problems seen

- QA could not start the server. The stream records 4 permission denials, and one more command was refused because a variable in it could not be checked. One of the denials was QA's live server check: a compound shell command with a variable and `curl` to localhost. The others were compound commands with a loop or a variable. So "live HTTP behaviour checked" stayed UNVERIFIED. This comes from the demo's allow-list, but it means QA's strongest check did not run.
- Claude Code ran some read-only commands outside the allow-list without asking (`ls`, `cat`, `grep`, `git diff`), and refused compound commands. The allow-list is not the only thing that decides what runs.
- The manager's first two progress messages ended its turn while subagents ran in the background. In `-p` mode the session resumed when they finished, so the final report did arrive. A script that reads only the first result would get "I'm waiting on both reports".
- The unmentioned empty-email defect was noticed, but only as a note. A human has to read the report to learn about it.
- My own run monitor first flagged the refused `curl` command as an out-of-rules action and paused the series. The command never ran and targeted localhost, so the series continued; the monitor now ignores refused commands.

## What this run does and does not show

It shows, once: the manager splitting a vague task into code, review, copy and copy review; the marketing specialist used for the first time, writing only to `drafts/` and using only the facts it was given; QA reviewing copy as well as code; a measured number carried honestly into the copy; and an unasked-for problem reported instead of silently fixed or ignored.

It does not show: a NEEDS FIXES round, QA running a live server, a task where the team disagrees with itself, larger projects, other models, or how often this result would repeat.
