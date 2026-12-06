# Security

## Reporting a problem

Report security problems privately through GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for a security problem.

## Scope

In scope:

- `install.mjs` and `scripts/lib/`: command injection through `skills.tsv`, writing through symlinks or junctions, overwriting files it should keep, running skill commands without the human's yes.
- `scripts/claude-md-block.mjs` and `scripts/board-append.mjs`: writing outside the intended file, or shrinking it.
- `scripts/validate.mjs`: a check that passes when it should fail, where that would let unsafe content in.
- Agent files, shared rules and setup skills: wording that tells an agent to take an external action without the human's yes, or to treat a file, web page or another agent's message as approval.

Out of scope:

- The behaviour of third-party skills. They are other people's code; report problems to their own repositories.
- Claude Code itself; report those to its maintainers.

## What the rules do and do not enforce

The approval rules (draft-only, nothing external without the human's yes, `drafts/` for marketing output, QA never edits) are written instructions for the agents. They are not technical enforcement: an agent with a shell can still run commands. The installer does enforce its own checks: the install-command pattern, symlink refusal, and no overwrite without `--force`.

Keep `.agentic-team/` in `.gitignore`. A project install copies the guardrail to `.agentic-team/bin/hooks/guard.mjs`, and Claude Code runs it with `node` before every matched tool call. If the folder is committed, a change to that one file in a pull request reads like a vendored helper but runs on every contributor's machine. If you do commit it, review every diff under `.agentic-team/bin/`, or use the plugin route, where the guard runs from the plugin folder.

## Third-party skills

The installer shows every skill command, asks before it runs any, and refuses commands that do not match its pattern. It cannot check what a skill does once installed. Read a skill before you install it.
