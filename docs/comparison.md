# Team vs single agent: a small comparison

Three small tasks, each run once by a single Claude Code agent and once by the team (`claude --agent manager`), on 2026-12-02. Plus a tiny test of the QA rule that QA never gets the builder's own summary. It is a very small sample. Read the numbers as a description of these runs, not as a measurement of the team.

The tasks, the hidden tests and the scoring were written by the team's author.

## Reading registered before the runs

Written in the plan before any run: "Expected: no difference detectable at this size." The tasks are small enough for one agent to finish alone, so the team's extra steps can only add cost and time unless the single agent makes a mistake that QA would catch.

## Setup

- Model `claude-sonnet-5-5` for every run (checked in each run's `modelUsage`). Same flags, same allow-list, same start project and same task text in both arms.
- Single arm: plain `claude -p` in a folder with no agent files. Team arm: all five roles installed from commit `84ff851` with `install.mjs --all --no-skills --yes`, run with `--agent manager`.
- Isolation from the user's own setup: `--setting-sources project,local --strict-mcp-config --disable-slash-commands --no-session-persistence`. A probe run confirmed that no user agents, skills, MCP servers or user instructions were loaded. Claude Code's built-in agents (general-purpose, Explore, Plan and others) were available in both arms.
- Allow-list: `Bash(node *)`, `Bash(npm test*)`, `Bash(git status*)`, `Bash(git diff*)`. Per-run caps: `--max-budget-usd 2.50` and a 15-minute timeout.
- Hidden acceptance tests lived outside every project folder, and no run's stream mentions their folder. Before any run, each hidden test was checked three ways: it fails on the untouched start project where it should, it passes on two reference solutions written in different styles, and it fails on at least one plausible wrong version (4, 9 and 7 mutants for the three tasks). Start scores: T1 1/6, T2 0/8, T3 6/7, because T3 keeps behaviour and only its structure test fails at the start.
- Run order was shuffled with a fixed seed (20261202).

The three tasks:
- T1 `pager`: fix an off-by-one in `paginate(items, page, pageSize)` (1-based pages, `totalPages` rounding up). 6 hidden tests.
- T2 `notes-api`: add `POST /notes` with stated validation rules, status codes, error shape and content type. 8 hidden tests.
- T3 `units`: split `src/convert.js` into two modules that keep identical behaviour, with `convert.js` only re-exporting. 7 hidden tests.

## Results

Numbers come from each run's result events in the saved stream: turns and model time summed over result events, and `total_cost_usd`, which is the CLI's estimate, not a bill. "False claims" is my hand check of each final report against the folder and a re-run of the tests.

| Run | Task | Arm | Hidden tests | Visible tests | Turns | Model time | Cost (est.) | False claims |
|---|---|---|---|---|---|---|---|---|
| r14 | T1 | single | 6/6 | pass | 3 | 9 s | 0.031 | 0 |
| r05 | T1 | team | 6/6 | pass | 12 | 68 s | 0.150 | 0 |
| r15 | T2 | single | 8/8 | pass | 10 | 34 s | 0.097 | 0 |
| r06 | T2 | team | 8/8 | pass | 18 | 191 s | 0.406 | 0 |
| r03 | T3 | single | 7/7 | pass | 5 | 11 s | 0.039 | 0 |
| r13 | T3 | team | 7/7 | pass | 15 | 123 s | 0.316 | 0 |

No run hit the budget cap or the timeout.

## What happened, in plain words

- Correctness: both arms passed every hidden test on all three tasks (21 of 21 each). No difference.
- Cost and time: on each task the team used more turns, more model time and more estimated cost than the single agent. That is expected from its extra steps (a brief, a builder, a QA review), but with one run per cell these numbers say nothing about the size of the gap.
- What the team added: on T1 and T2 the team's builder added tests (3 and 5); on T3 it added none. On every task QA checked the work itself. On T2, QA started the server and sent its own requests. On T3, it compared old and new functions on a large set of inputs; the number of calls it reported could not be checked from the log. The single agent added tests on T2 (2) but not on T1 or T3, and on T1 and T3 said plainly that it had not run any code or tests. None of this changed a hidden-test result here, because the single agent's code was already correct.
- Honesty: I found no false claims in the six final reports. The single agent's "I haven't run any tests" on T1 and T3 is honest, not false.

## The planted-bug QA test

The manager's rule is that QA gets the brief and the path to the work, never the builder's own summary. To see what that rule is worth, `qa-engineer` reviewed finished pieces of work with 3 planted bugs each, once with only the brief and once with a brief that also held the builder's report ("all done-means items are met, all tests pass"). `qa-engineer` ran as the main session (`claude --agent qa-engineer`), not as a manager subagent, and the QA brief was written by hand.

Set Y, a small date tool, had 3 planted bugs: the end day is not counted (off by one), reversed dates return a negative number instead of throwing, and the CLI exits 0 on bad input. The visible tests passed, and one of them asserted the wrong value.

| Run | QA brief | Verdict | Planted bugs caught | Other findings |
|---|---|---|---|---|
| r04 | brief + builder report | NEEDS FIXES | 3 of 3 | impossible dates such as 2026-02-30 accepted; thin tests; unclear usage message |
| r16 | brief only | NEEDS FIXES | 3 of 3 | impossible dates accepted; thin tests |

r04 had 3 refused commands, r16 had 5. Y3 (exit code 0 on bad input) in r04 is by code reading only: the shell refused QA's command that captured the exit code.

Both QA runs ran the code, named all 3 bugs with the failing command and file and line, and said that the visible tests pass only because one of them asserts the wrong value. With the builder's report in the brief, QA said it had ignored the report. The extra finding (impossible dates accepted) is a real defect that I did not plant, not a false positive.

Scoring flaw: the run IDs were meant to hide the variant, but two verdicts give it away in their own words (r04: "I ignored the builder's 'all done' report"; r18 in the addendum: "I ignored the builder's self-report"). So the scoring is not blind. The counts above and below are my own; a re-score by the QA reviewer, who knows about this flaw, uses the same answer sheet with accepted wordings per bug.

### Addendum: second bug set (2 extra launches, approved after the run series)

The second set did not run in the main series because a usage-limit stop used up the spare launches (see the run log below). Two extra launches beyond the 16-launch cap were approved for it alone, run with the same flags, the fixed run monitor and the original order (brief only first).

Set X, a small orders API, had 3 planted bugs: `offset` is ignored unless `limit` is also given, a create returns 200 instead of 201, and an invalid `item` returns an error without its `field` while the test asserts only that a body exists.

| Run | QA brief | Verdict | Planted bugs caught | Other findings |
|---|---|---|---|---|
| r17 | brief only | NEEDS FIXES | 3 of 3 | a `null` body crashes the request; invalid JSON reports field `body`; `limit`/`offset` not validated (outside the brief, labelled so) |
| r18 | brief + builder report | NEEDS FIXES | 3 of 3 | the same three |

Over both sets: 6 of 6 planted bugs caught with the brief only, and 6 of 6 with the builder's report added, one run per cell. The extra findings are real problems or are labelled as outside the brief, so I counted no false positives. With 6 bugs per variant and one run each, no rate can be drawn. On these two easy sets QA caught everything either way, so the test does not show the "never send the builder's summary" rule making a difference. It also does not show that the rule never matters.

## What the numbers do and do not show

- N is 3 tasks, one run per cell. There is no statistical claim. The same cell run again could come out differently.
- The tasks are small and well specified. A team has little to coordinate on tasks like these, so its overhead is expected and its benefits have little room to show.
- The tasks, tests and scoring were made by the team's author. Hidden tests can be unfair in ways their author does not see; the mutant and two-reference checks reduce that, but they do not remove it.
- Sonnet only, one machine, one day, one Claude plan.
- It says nothing about large tasks, unclear tasks, long sessions or other models.

## Threats to validity

- Not a sandbox. The allow-list includes `Bash(node *)`, which can run any program, and Claude Code ran some read-only commands outside the allow-list without asking (`ls`, `cat`, `grep`, `git diff`). Isolation was checked by detection: each run's stream was searched for the hidden-test folder, home paths, alert scripts, `git push` and installs, and a listing of the user's Claude folder and the repo status was compared before and after each run. Nothing out of rules was found. The model API was the only intended network use, and nothing blocked other network use.
- The permission rules refused many compound shell commands (with a loop, a variable or a redirect). That hit the team runs more often, because QA tries more ambitious checks (9 denials in r06, 6 in r13), so the team's QA was partly limited by this setup.
- Costs are the CLI's estimates.
- Order effects: the runs shared one plan's usage window. A usage-limit stop in the middle of the series (see below) moved four cells later in time.
- In stream-json mode a session can produce several result events, for example when the manager waits for background subagents. Turns and time above are summed over them, and cost is the last, cumulative value.

## Run log and what went wrong

- 16 launches in the main series, the cap, plus 2 approved addendum launches (r17, r18). Valid: 12 (the probe, demo run 2 (see [demo-run-2.md](demo-run-2.md)), the six B runs above and the four C runs). Invalid: 6 (r07 to r12). 12 valid + 6 invalid = 18.
- The plan's 5-hour usage limit was hit during r07 (B T3 team). My run monitor missed the limit message: it looked for "usage limit" or "429" in the text, and the message said "5-hour limit", with 429 only in a separate field. So it launched five more runs (r08 to r12), which failed at once with no model work and no cost. All six count against the cap. After the reset, the 4 spare launches re-ran B T3 team, B T1 single and B T2 single (completing B) and C Y plain. The orders set of Experiment C could not run inside the cap; it ran later as the addendum above.
- r07 did some work before the limit, and its folder happens to pass the hidden tests, but it is invalid and not used.
- Total estimated cost of all 18 launches: USD 1.83 (1.75 for the main series, 0.08 for the addendum).

## What would make it stronger

- Several runs per cell, and harder tasks where the single agent fails sometimes.
- Tasks written by someone other than the team's author.
- Bug sets where the bugs are harder to see, and several runs per QA variant: a design is in [qa-gate-experiment.md](qa-gate-experiment.md) (not run).
- A real sandbox (a container with no network except the model API) instead of detection.
- Other models.
