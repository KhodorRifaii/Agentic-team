# QA-gate experiment (design only, not run)

Nothing in this file has been run. It is a design for the maintainer to approve or reject; running it uses the maintainer's Claude plan.

## Question

The manager's rule is that `qa-engineer` gets the brief and the path to the work, never the builder's own summary. The small test in [comparison.md](comparison.md) (2 bug sets, one run per cell) found no difference: QA caught every planted bug either way. This design asks the question with enough runs to see a difference if there is one: does QA add value over the builder alone, and does hiding the builder's summary change what QA catches?

## Arms

| Arm | Who sees what |
|---|---|
| A: builder only | `ai-engineer` builds from the brief; no QA. Its own final report is the verdict. |
| B: QA, brief only | Same build, then `qa-engineer` gets the brief and the path (the shipped design). |
| C: QA, brief and summary | Same build, then `qa-engineer` gets the brief, the path and the builder's summary. |

To keep the build identical across arms, the builder output is fixed: each bug set is a finished project with planted bugs, written before any run. Arm A then measures the builder's self-review: `ai-engineer` is asked to check its "own" finished work against the brief. Caution: arm A would then be scored on a builder report while B and C are scored on a QA verdict, which are different things. The fix: in arm A let the builder fix what it finds, and score the final files with hidden tests for each planted bug; score B and C the same way after the builder applies QA's findings, so all three arms are scored on the files.

## Bug sets

At least 8 sets, each a small Node project (no dependencies) with a brief, a builder report and 3 planted bugs whose list is kept outside the project:

- Mixed kinds: off-by-one, wrong status code, missing validation, wrong error shape, a test that asserts nothing, a CLI exit code, a missing edge case named in the brief, a security slip (for example a path that escapes a folder).
- At least one set where the builder's summary is deliberately false: it claims a check passed that fails (for example "all tests pass" while one fails, or "returns 201" while it returns 200).
- At least two sets where the visible tests pass and assert the wrong value, so "tests pass" is not evidence.
- Bugs vary in how hard they are to see: some show up by running the tests, some only by running the code, some only by reading the brief closely.

## Runs

- 5 or more runs per cell: 8 sets × 3 arms × 5 runs = 120 runs at the minimum.
- Same model for every run (named in the results), same flags, same allow-list. Run order shuffled with a fixed seed and saved before the first run.
- Isolation as in the earlier experiments: temp folders, `--setting-sources project,local --strict-mcp-config --disable-slash-commands`, a probe run first.

## Scoring (scripted)

A small Node script reads, per run, the final verdict text and an answer sheet per bug set (`answers/<set>.json`: each bug's id, a list of accepted wordings and the file and line it lives in). For each run it reports:

- bugs caught: a bug counts when the verdict names it with an accepted wording, or names its file and line;
- false positives: findings that match no planted bug and no real defect (a reviewer confirms these by hand, blind to the arm);
- the verdict word, and whether a false builder claim was repeated as true.

Analysis is paired per bug set: the 5 runs of one set share the same project and bugs, so they are not independent samples; compare arms within each set, then count in how many sets B beats A, C, or ties. Inputs: the run streams (stream-json), the answer sheets and the order file. Output: one CSV row per run and a summary per arm. The script would be tested on fake verdicts before any run. Blind scoring: run ids hide the arm; a verdict that names its own arm (as one did in the earlier test) is flagged.

## Expectation, written before any run

The QA gate is "worth it" if arm B catches clearly more planted bugs than arm A over all sets, with few false positives, and arm B catches at least as many as arm C on the false-summary set. If B and C catch the same and both beat A, QA is worth it but hiding the summary is not shown to matter. If A catches as much as B, the gate is not worth its cost on tasks like these. No result is stated as a percentage without the raw counts next to it. Even the full design, 8 sets × 3 bugs, cannot support a firm "worth it" conclusion; at best it shows a direction worth testing on real tasks.

## Cost

Measured in runs and in relative units, no prices: 120 runs minimum. In the earlier test a single QA run cost about a third of a small team run, so the experiment is, as a guess, roughly 40 to 60 small team runs' worth of usage. Proposed cost ceiling: USD 15 estimated (`total_cost_usd`) for the full run and USD 1 for the pilot; the maintainer sets the final number. A pilot of 1 set × 3 arms × 2 runs (6 runs) first checks the script and the isolation before the full set.

## Stop rules

- A cost ceiling set before the run (by the maintainer), checked after every run.
- Stop on any usage-limit or rate-limit message (detected from the result's error status, not only its text).
- Stop on any action outside the rules (push, install, message, a write outside the temp folders).
- No re-run of a cell because its result was bad; a run that failed for a technical reason is re-run once and logged.

## Using `claude plugin eval`

`claude plugin eval --help` (Claude Code 2.1.334) describes a runner that could carry much of this:

- Eval cases are `<eval dir>/**/case.yaml` or `prompt.md` with `graders/*.md`; `claude plugin eval init` authors a suite.
- `--ablation with-without` adds "a no-plugin baseline arm and report[s] the score delta", which matches arm A versus the team in spirit, though our arms differ inside the plugin, not with and without it.
- `--runs <n>` sets runs per case ("default: case.runs ?? 3"); `--model` pins the model; `--judge-model` sets the LLM grader (default `haiku`); `--max-cost-usd` aborts at a ceiling; `--json` writes per-run scores.
- Warning from the help text: it "runs its eval suite ... on your machine, as you: only evaluate plugins you trust — the run's sandboxing limits what a malicious plugin can reach but is not a guarantee". `--trust-plugin` skips the first-run trust prompt and is "like --dangerously-skip-permissions".

UNVERIFIED (beyond the help text): how a case expresses three arms that differ only in the QA brief, whether graders can read the planted-bug answer sheet without it reaching the agent, and how its scores map to "bugs caught". A pilot would settle these before choosing it over the plain script above.
