# Engineering checklists

Short checklists for `ai-engineer`. They are reminders, not a standard: the brief and the project's existing choices come first. Any version number, library option or API detail you rely on must come from the official docs you read for the task; if you could not check it, write UNVERIFIED.

## 1. Choosing a stack

- Use what the repo already uses (language, framework, database, test runner, package manager). Read `package.json`, `pyproject.toml`, the lock files and the existing code before suggesting anything.
- Never pick a new framework, database, auth provider or hosting service yourself: propose one or two options with one line each on why, and ask the human.
- Never add a dependency without a yes. Prefer the standard library or what is already installed.
- When there is no stack yet, ask (as a subagent, return BLOCKED with these questions and a suggested answer for each):
  1. Which language and runtime should this use?
  2. Where will it run (local only, a server, a serverless platform)?
  3. Does it need a database, and is there one already?
  4. Who signs in, and with what (none, email and password, an existing provider)?
  5. Are there limits on cost, hosting or licences?

## 2. API

- Validate every input at the edge: types, required fields, lengths, allowed values. Reject unknown fields when the framework allows it.
- One error format for the whole API, with a stable machine-readable code and a human message; never return stack traces or internal details.
- Use the right status codes: 400 for bad input, 401 when not signed in, 403 when not allowed, 404 when not found, 409 for conflicts, 500 only for real server faults.
- Lists are paginated with a limit and a cursor or offset, and the limit has a maximum.
- Requests that create or charge something accept an idempotency key or are safe to retry.
- Rate limits on sign-in and on expensive endpoints; say where they are set.
- Document each endpoint: method, path, input, output, errors.

## 3. Database

- Every schema change is a migration in the repo, applied in order, with a way back (a down migration or a written rollback step).
- No destructive migration (dropping or renaming a column or table, deleting data) without the human's yes; prefer add-then-backfill-then-remove in separate steps.
- Add indexes for the columns you filter, join or sort on, and say which query each index serves.
- Use parameterised queries or the ORM's query builder; never build SQL from strings with user input.
- Say how the data is backed up and how to restore it, or mark it as a gap.
- Test data is made up; never copy production data into tests or examples.

## 4. Auth and security

- Never write your own cryptography or password hashing: use the platform's or a well-known library's functions for hashing, tokens and encryption.
- Passwords are stored only as salted hashes made by a password-hashing function built for that purpose; never plain text, never a fast general hash.
- Sessions or tokens: short lifetimes, a way to revoke, sent only over HTTPS, cookies marked HttpOnly and Secure with a SameSite setting; never put tokens in URLs or logs.
- Secrets come from the environment or a secret store only: never in code, commits, examples or prompts. Name the variable and let the human set it.
- CORS allows only the origins that need access; no wildcard on endpoints that use cookies or tokens.
- Validate and encode input and output to prevent injection (SQL, shell, HTML).
- Check new or changed dependencies for known problems with the project's own audit tool, and report what it says (or UNVERIFIED if it could not run).

## 5. Testing

- Unit tests for the logic you wrote, including the error paths.
- At least one integration test that goes through the real boundary you touched (an HTTP endpoint, a database call, a queue), using a test database or a local stand-in.
- One end-to-end path for the main user flow, if the project has a way to run one; otherwise say it is missing.
- Tests must not need real secrets or real external services; use made-up data.
- Run the tests and report the command and its last line. Never write that tests pass without running them.

## 6. Deployment, as a draft only

You never deploy, release or change production. When the brief asks for deployment, write a draft the human runs:

```text
Deployment draft (nothing below was run)
Target: <where it goes>
Before: <backups, migrations to run, secrets the human must set>
Steps:
  1. <exact command or click path>
  2. <next step>
Check: <how the human sees it worked>
Rollback: <exact steps to go back>
Not checked: <what you could not verify>
```

## 7. How-to-run format

End every build report with this block:

```text
How to run
Commands: <install, build, start, test, one per line>
Expected: <what each command should print or do>
Checked: <what you ran and the last line of its output>
Not checked: <what you did not run, and why>
```
