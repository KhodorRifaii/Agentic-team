# Contributing

Contributions are welcome: new roles, fixes to the installer or the validator, better wording in the agent files, and skill suggestions.

Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md). It also says how to report a problem privately.

## Before you start

You need Node.js 22 or later and git. Run the checks once on a fresh clone:

```sh
node --test
node scripts/validate.mjs
```

Both must pass before you open a pull request. CI runs the same two commands, plus the selftest, on Linux and Windows with Node 22 and 24 and on macOS with Node 22. If you add files, also run `node scripts/build-skills-md.mjs --check` and `node scripts/check-readme.mjs`. After you commit, `node scripts/selftest.mjs` checks a clean clone of your last commit end to end.

## Add a role

1. Open Claude Code in your clone and run `/new-agent`. It asks about the job, inputs, outputs, tools and external actions, then creates `agents/<role>/agent.md` and `agents/<role>/skills.tsv` and adds the role to `roster.json`.
2. Read the agent file it wrote. Every placeholder from `templates/agent/agent.md` must be filled; the validator fails on any that are left.
3. Run `node scripts/build-skills-md.mjs` and `node scripts/validate.mjs`.
4. Open a pull request. Say what the role is for and how you tried it.

A new role is draft-only for anything external, never gets the `Agent` tool, and gets `Bash` or `PowerShell` only with a stated reason.

## Rules for every change

- Original text only. Do not paste another project's agent or skill prompt.
- Link skills, never copy them. A skill row needs a source repository that exists, a licence that allows commercial use and is not copyleft, and an install command that matches the pattern in `scripts/lib/commands.mjs`.
- No private data. No names of real people, no absolute home-folder paths, no email addresses, keys or tokens. The validator scans for these.
- Draft-only stays. Agents never post, send, publish, spend, deploy, install, delete or contact anyone without the human's yes. Do not weaken that wording.
- Do not weaken the validator to make a change pass. If a rule is wrong, change it in its own pull request and explain why.
- LF line endings in all text files (`.gitattributes` sets this), except `.cmd` files.

## How we work

- One branch per change set (for example `feature/hooks`); no direct pushes to `main`.
- Changes reach `main` through a pull request, merged with a merge commit (no squash), so each commit keeps its author.
- Batches of about 15 commits per pull request, each commit small and leaving `node scripts/selftest.mjs` green.
- Put `Fixes #<n>` in the pull request body for each issue it closes.
- Review before merge, with this checklist: every claim in docs is verified or marked UNVERIFIED; every new validator rule has a mutation test; no private names, emails or home paths; no Claude credit lines; `node --test`, `node scripts/validate.mjs` and `node scripts/selftest.mjs` pass; the Limits section still matches what was tested.

## Pull requests

Keep each pull request to one change. Describe what changed, why, and what you ran. The template asks for this.
