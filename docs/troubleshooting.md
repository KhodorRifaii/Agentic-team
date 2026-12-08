# Troubleshooting

## The skills step stops with a Node version warning

The skills CLI that installs third-party skills declares Node 22.20 or later. On an older Node the installer still copies every file, prints a warning, skips the skills step and exits with code 1. Upgrade Node and run the `RUN` commands the installer printed, inside your project. Or install without skills: `node install.mjs --all --no-skills --target my-project`.

## `claude --agent manager` says the agent is not found

- Run it from the project you installed into. The agent files live in that project's `.claude/agents/`.
- Check that `.claude/agents/manager.md` exists there. If you installed with `--global`, the files are in your user Claude folder instead (`CLAUDE_CONFIG_DIR` if set, otherwise `~/.claude`).
- Check `claude --version`. If the `claude` command itself is not found, see [Claude Code's install guide](https://code.claude.com/docs/en/setup).

## The installer refuses to write

- `these files exist and differ`: a file you changed would be overwritten. Re-run with `--force` to replace it, or keep yours. Lessons, `board.md` and `decisions.md` are never overwritten, even with `--force`.
- `refusing to write through a symlink` or `refusing a symlinked target`: point `--target` at the real folder.
- `not a folder`: a file sits where the installer needs a folder. Move it and run again.

## The installer refuses `AGENTS.md` or `CLAUDE.md`

The installer writes a marked block into each: the team charter between `agentic-team:charter-start` and `agentic-team:charter-end` in `AGENTS.md`, and the `@AGENTS.md` import between `agentic-team:import-start` and `agentic-team:import-end` in `CLAUDE.md`. It never writes through a link. An `AGENTS.md` that is a link (for example to `CLAUDE.md`) is kept as it is: the charter is then not written, and no import is added. To get the charter, replace the link with a real AGENTS.md, or copy the block by hand. A `CLAUDE.md` that links to the project's `AGENTS.md` is kept too. It stops, and changes nothing, when one of these files has a start line without its end line (or the reverse, or two of either), when `CLAUDE.md` is a link to any other file, or when a file is a folder, is not UTF-8 text or cannot be written (read-only). Fix the file by hand (for example replace the link with a real file), or install with `--no-agents-md` to leave both files alone. A `CLAUDE.md` that already has an `@AGENTS.md` line of its own (outside fenced code and HTML comments) is kept as it is; an inline mention in prose gets the marked import added as well. Whether Claude Code then loads `AGENTS.md` twice is not stated in its docs (UNVERIFIED); at worst it costs context.

## The installer refuses the memory folder (`--memory`)

Each refusal names the reason. What to do:

- Root, drive root or home folder itself: pick a folder inside your vault, for example `<vault>/Agentic-team`.
- The project folder, a folder inside it or containing it, `.agentic-team/` or the repo or plugin folder: use a folder outside the project.
- The vault root (it has an `.obsidian` folder): use a subfolder, for example `<vault>/Agentic-team`.
- `memory.json is not a regular file`: it is a folder or a link. Remove it, then re-run with `--memory`.
- A path with `.obsidian` in it: that is Obsidian's settings folder. Use a normal folder in the vault.
- Exists but is not a folder, or the parent does not exist: check the path for a typo. Only the last folder is created.
- A link, or a folder under a link: use the real path. On macOS `/tmp` is a link to `/private/tmp`.
- `memory.json already points to ...`: re-run with the same `--memory` folder, or add `--force` to switch. Old state files are not moved.
- `memory.json is not valid JSON` or `must be exactly ...`: fix the file to `{"version":1,"memoryDir":"<absolute path>"}` or delete it. While it exists and is broken, nothing falls back to `.agentic-team/`.

### Synced vaults (Dropbox, iCloud)

The memory folder may not be under a link, so use the folder's real path:

- Dropbox on current macOS lives under `~/Library/CloudStorage/` (for example `~/Library/CloudStorage/Dropbox/<vault>/Agentic-team`); a `~/Dropbox` shortcut, if you have one, may be a link and is then refused.
- iCloud Drive: pass the real path under `~/Library/Mobile Documents/`, not a shortcut or alias.
- Run `realpath <folder>` (or `pwd -P` inside it) to see the real path, and pass that. These paths are typical layouts, not tested here.

## A tool call fails with "Agentic-team guardrail: ..."

The message says what was blocked (`BLOCKED: <tool> by <role>`), why, and that routing around it counts against the agent's work: the agent must stop, not route around it, and report it as `Rule break: ...`, or as `Guard false block: ...` when the call only mentioned the words, then reword (`shared/agent-rules.md` section 9).

The guardrail hook refused the call because the role wrote outside its folder (manager: the state folder, but not `.agentic-team/memory.json`, `shared/`, `bin/` or `tmp/`; marketing specialist: `drafts/`; QA: the temp folder or `tmp/`, `build/`, `dist/`, `out/`, `coverage/`, `.agentic-team/tmp/`) or a builder ran `git push`, `npm publish` or a download piped into a shell. Do that step yourself, or move the file to the allowed folder. To remove the hook from a project, delete its entry from `.claude/settings.json`, or re-install with `--no-hooks` in a fresh project.

### Known false blocks and gaps

- The builders' rule matches command text, so a command that only mentions a push is blocked too: `echo git push`, `git log --grep="git push"`, and also `git push --dry-run`. Rephrase, or run it yourself.
- Known bypasses of the builders' rule: `curl x | tee f | sh`, `curl x | xargs sh`, a backtick form of `sh -c`, downloading a script and running it in a second command (`curl -o i.sh ...` then `bash i.sh`), and more than 32 words before `npm publish` (the rule looks that far to stay fast). `git push` behind any number of global options is caught: a linear parser backs up the push regex and can only add blocks. Text that only mentions a push stays a false block on purpose: lifting it would mean trusting the parser to allow what the regex blocked, and a parser miss (`eval`, an alias, `xargs`) would then let a real push through. The rule stops honest mistakes, not someone trying.
- QA shell rule (qa-engineer's Bash and PowerShell): it reads the command text, so some harmless forms are refused: a write in the project root (`echo x > notes.txt`), `/tmp` on macOS (the allowed OS temp folder there is `$TMPDIR` under `/var/folders`; use `.agentic-team/tmp/`), `cd tmp; cmd` with `;` (a `cd` counts only before `&&`), `git commit --dry-run` and any git subcommand not on its read-only list, `$((...))` inside `[ ]`, and a heredoc whose closing word has spaces around it. The refusal names the real temp folder. Known bypasses: a target in a variable (`f=src/a; echo x > $f`) or a loop variable, `ls | xargs rm`, `find -exec`, a script (`bash check.sh`, `pwsh -File`), another language (`node -e`, `python -c`), `-EncodedCommand`, `Start-Process`, .NET calls such as `[IO.File]::WriteAllText`, a PowerShell pipeline into `Remove-Item`, write tools it does not know (`sort -o`, `awk`, `sed w`, `rsync`, `gzip`, `zip`, `7z`, `split`, `sponge`, `ed`, `vim -c`, `install -d`, `robocopy`, `busybox`), formatters other than prettier, biome, eslint and stylelint (`black`, `ruff --fix`, `gofmt -w`, `clang-format -i`, `cargo fmt`, `npm run format`, `npm install` editing the lock file), output flags it does not read (`curl -D`/`-c`/`--trace`/`--stderr`, `wget -o`/`-a`/`-P`, plain `wget url`, `find -fprint`, `find` with leading options such as `-L` before its folders), and more stdin script forms (`bash -s`, `sh -s --`, `bash -O opt` with a heredoc, `source /dev/stdin`, `. /dev/stdin`, `bash /dev/stdin`, `fish`, `csh`, `xargs sh -c`). QA's instructions say to run formatters and linters in check mode only. A `cd` counts only when `&&` follows it, not in a pipeline or a background list; a command that sets `CDPATH` or a `GIT_*` variable, or uses `~user`, `~+`, `~-` or an unquoted `{a,b}`, `[x]` or `?` in a write target, is refused. `git -c` is allowed only for display settings (colour, `user.name`/`user.email`, `core.pager=cat`). A guardrail for honest mistakes, not a sandbox; an OS-level write sandbox for QA's shell would be the stronger control (open item).
- Windows paths in the `\\?\C:\...` long-path form are not normalised by the guard; such a path may be refused or let through. Not tested.
- Links: the guard follows links in the part of the path that exists. A link created after the check, between the check and the write, is not caught.
- The hook fails open: a missing `node`, a deleted guard script, a crash or a timeout (10 s) allows every call.

### Codex (`--tools codex`)

- Codex skips a project hook until you review and trust it (and again after the installer changes it). Codex lists hooks that need review; see its [hooks docs](https://developers.openai.com/codex/hooks).
- The entry in `.codex/hooks.json` holds the shim's absolute path. After moving the project, run the installer again: it updates its own entry and keeps your other hooks.
- `skipped .codex/hooks.json (the project path has a character ...)`: the project path has `"`, `%`, `$`, a backtick, `!`, a line break or (off Windows) a backslash, which a hook command string cannot hold safely. Move the project to a plain path, or go without the Codex hook.
- Every call allowed with `guard: role unknown`: Codex did not send the agent's name in the hook input. By the 0.171.0 source it sends one only inside a subagent it spawned, never for the main session; live behaviour is UNVERIFIED ([tool-facts.md](tool-facts.md#hooks-in-other-tools)).
- Codex rejects the whole `.codex/hooks.json` when it has an unknown top-level key (seen with Codex 0.171.0 in a local test: `unknown field 'extra'`), so a typo there turns off every hook in the file, not only ours.
- To check offline (no model call) that Codex finds the hook and whether it is trusted, ask `codex app-server` for `hooks/list` over its JSON-RPC interface; in a local test with Codex 0.171.0 our entry showed matcher `Bash|apply_patch` and trust status `untrusted` until reviewed.
- A command that holds `*** Begin Patch` and also names `apply_patch` or `applypatch` is read as a patch: the manager, marketing specialist and QA are refused when it names no readable path, a path outside their folders, or a `cd` target the shim cannot read. A `grep` for the marker alone is not a patch. Rephrase, or run it yourself.
- To remove it, delete the entry from `.codex/hooks.json`.

## Claude cannot reach the memory folder

The memory folder is usually outside the project. In a headless test (`claude -p`, 2026-12-02) Claude Code refused to read or write it until it was started with `--add-dir`; the manager then stopped and asked instead of writing to `.agentic-team/`. Start with `--add-dir <memory folder>`, for example `claude --agent manager --add-dir <vault>/Agentic-team`. An interactive session may ask for permission instead; that was not tested.

## `/assemble` stops with a line starting with `STOP:`

The block writer found something it will not change on its own: a symlinked or non-UTF-8 `CLAUDE.md`, or markers in an odd state (start without end, two blocks). Fix the file by hand and run `/assemble` again.

## Plugin agents do not show up (plugin route, experimental)

- In your shell, run `claude plugin validate .` in the repo folder (it checks the manifests and lists the agents and skills) and, after installing, `claude plugin details agentic-team` (it lists what the installed plugin provides). Both commands only read.
- Plugin agents are named `agentic-team:<role>`, for example `claude --agent agentic-team:manager`. This form is documented for plugin agents but not yet tested with this plugin.
- The plugin does not create the project files on its own: run `/agentic-team:agentic-team-init` first.

## Teammates appear instead of subagents (agent teams)

Agent teams are a separate, experimental Claude Code feature: "Agent teams are experimental and disabled by default. Enable them by setting `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`" (https://code.claude.com/docs/en/agent-teams). Teammates are separate Claude Code instances that message each other and share a task list; subagents, which this team uses, report back to the session that started them. The docs also say: "while agent teams are enabled, a subagent that Claude names launches as a teammate, so teams can form even when you didn't ask for one", and that in `-p` mode "Claude doesn't spawn teammates". This team is built and tested for subagents only. If the manager's helpers show up as teammates, set `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` to `0` in your settings.

## Windows

The unit tests and the validator pass in GitHub Actions on `windows-latest`. These notes are still unverified, because nothing has been tried by hand on a real Windows machine (see `docs/open-items.md`).

- Use the launcher `.agentic-team\bin\<role>.cmd`, or run `claude --agent <role>` from the project folder.
- Without Git for Windows, Claude Code has no Bash tool; `ai-engineer` and `qa-engineer` can use the PowerShell tool instead.
- For the board and lesson append in PowerShell, set `$OutputEncoding` to UTF-8 first, as `shared/agent-rules.md` shows; otherwise non-ASCII text arrives as `?`.
