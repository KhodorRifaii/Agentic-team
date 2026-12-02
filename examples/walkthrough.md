> Format example, not real output. This walkthrough shows the intended order of one task through the manager, using the other example files. One real toy run is recorded separately in [docs/demo-run.md](../docs/demo-run.md).

# What a run looks like

The goal given to the manager: `Add a /health endpoint to the API and draft a short changelog note for it.`

1. The manager writes a brief for the AI engineer: [brief.md](brief.md). It saves it as `.agentic-team/briefs/T3.md`.
2. The AI engineer builds the endpoint and reports DONE with a board row: [ai-engineer-report.md](ai-engineer-report.md).
3. The manager sends the original brief and the changed files, not the report, to QA. QA answers NEEDS FIXES: [qa-verdict.md](qa-verdict.md).
4. The manager sends the findings back to the AI engineer. After the fix, QA is asked again. This loop repeats until QA says READY.
5. The marketing specialist drafts the changelog note in `drafts/`: [marketing-draft.md](marketing-draft.md). Nothing is posted.
6. For a later task, the prompt engineer drafts a prompt with test examples: [prompt-engineer-prompt.md](prompt-engineer-prompt.md). The results stay UNVERIFIED until an allowed model runs them.
7. The manager writes the board rows and the lessons, then reports to the human with `shared/report-template.md`. Posting the changelog note waits for the human's yes.

Each step's file shows the format only. One recorded run ([docs/demo-run.md](../docs/demo-run.md)) shows the brief, build and QA steps once; it did not use the marketing specialist.
