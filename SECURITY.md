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

## Third-party skills

The installer shows every skill command, asks before it runs any, and refuses commands that do not match its pattern. It cannot check what a skill does once installed. Read a skill before you install it.
