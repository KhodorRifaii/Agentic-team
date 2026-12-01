# Claude Code facts this repo relies on

Re-confirmed from the official docs on 2026-12-01 (Claude Code 2.1.333 installed locally).
If the docs change, this file and the agent files must change with them.

Sources:
- Subagents: https://code.claude.com/docs/en/sub-agents
- Skills: https://code.claude.com/docs/en/skills

## 1. Subagents can start subagents, up to three levels

> "By default, a subagent can spawn subagents of its own, up to three layers below the main conversation."

The limit is set with `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`. Status: confirmed.

## 2. The tool is named `Agent`; `Task` is an alias

> "In version 2.1.63, the Task tool was renamed to Agent. Existing `Task(...)` references in settings and agent definitions still work as aliases."

Status: confirmed. This repo writes `Agent` and rejects `Task` in non-manager agents.

## 3. The `Agent(type, ...)` allow-list only works in the main session

> "The `Agent(agent_type)` allowlist syntax applies only to an agent running as the main thread with `claude --agent`. In a subagent definition, listing `Agent` in `tools` lets that subagent spawn subagents of its own while the depth limit allows it, but any type list inside the parentheses is ignored."

Status: confirmed. Consequence: the `manager` must be started as the main session (`claude --agent manager`). Only the manager gets `Agent(...)`.

## 4. Skill frontmatter is optional; project skills load from `.claude/skills/`

> "All fields are optional. Only `description` is recommended so Claude knows when to use the skill."

> Project: `.claude/skills/<skill-name>/SKILL.md` (from the docs' skill location table, scope "Sessions in this repository").

Status: confirmed. Requiring `name` and `description` (and `name` equal to the folder name) is this repo's own convention, enforced by `scripts/validate.mjs`, not a Claude Code rule.

## 5. A main-session agent continues a subagent with `SendMessage`

> "Claude uses the `SendMessage` tool with the agent's ID or name as the `to` field to resume it. `SendMessage` doesn't require agent teams to be enabled."

Status: confirmed in the docs. Consequence: `SendMessage` is added to the manager's `tools`. Not yet run end to end; see `docs/open-items.md` once it exists.

## 6. `claude --agent <name>` starts a session as that agent

> "Pass `--agent <name>` to start a session where the main thread itself takes on that subagent's tool restrictions and model:"

`claude --help` lists `--agent <agent>`. Status: the flag is confirmed. That each of the five roles starts cleanly with its own tools is UNVERIFIED until a role is actually launched (planned in a later step).

## 7. Other facts used

- `--allowedTools` and `--permission-mode` appear in `claude --help` (checked locally).
- `--max-turns`: CONFIRMED in the CLI reference (https://code.claude.com/docs/en/cli-reference, checked 2026-12-01): "Limit the number of agentic turns (print mode only). No limit by default." It is absent from the local `claude --help` on 2.1.333. Subagent frontmatter also has `maxTurns`. A live check is still due in Step 4.
- Frontmatter `model: inherit` is documented: "`model` ... `sonnet`, `opus`, `haiku`, `fable`, a full model ID such as `claude-opus-5-5`, or `inherit`." Status: confirmed.

## 8. Windows, macOS and Linux (checked 2026-12-01 for the Node tooling)

The repo's tooling is Node (`install.mjs`, `scripts/*.mjs`) so it can run on all three. It has not been run on Windows yet; see `docs/open-items.md`.

### 8.1 Node refuses to spawn `.cmd` files without a shell (npx on Windows)

Source: https://nodejs.org/en/blog/vulnerability/april-2024-security-releases-2

> "Node.js will now error with `EINVAL` if a `.bat` or `.cmd` file is passed to `child_process.spawn` and `child_process.spawnSync` without the `shell` option set."

> "This vulnerability affects all Windows users in active release lines: 18.x, 20.x, 21.x"

Source: https://nodejs.org/en/blog/release/v20.12.2 lists "CVE-2024-27980 - Command injection via args parameter of `child_process.spawn` without shell option enabled on Windows". Exact fixed versions for the 18.x and 21.x lines: UNVERIFIED (the advisory page does not list them; only 20.12.2 was checked).

Source: https://nodejs.org/api/child_process.html ("Spawning .bat and .cmd files on Windows"):

> "On Windows, however, `.bat` and `.cmd` files are not executable on their own without a terminal, and therefore cannot be launched using `child_process.execFile()`."

> "If the `shell` option is enabled, do not pass unsanitized user input to this function. Any input containing shell metacharacters may be used to trigger arbitrary command execution."

Decision: the installer never uses a shell. It runs `process.execPath` (Node itself) with npm's `npx-cli.js` and an argument array (`scripts/lib/npx.mjs`). The path of `npx-cli.js` follows npm's own Windows shim `npx.cmd`, which sets `SET "NODE_EXE=%~dp0\node.exe"` and `SET "NPX_CLI_JS=%~dp0\node_modules\npm\bin\npx-cli.js"` and then runs `"%NODE_EXE%" "%NPX_CLI_JS%" %*` (read from the shim shipped with npm, 2026-12-01; not an official doc page). The shim prefers a newer `npx-cli.js` under the npm global prefix when one exists; the installer uses the one bundled next to Node. On macOS and Linux the same file sits at `<prefix>/lib/node_modules/npm/bin/npx-cli.js` (checked locally). If neither exists, the installer prints the commands instead.

### 8.2 Junctions and `lstat`

Source: https://github.com/nodejs/node/blob/v24.x/doc/api/fs.md (`fs.symlink`): "Windows junction points require the destination path to be absolute." The docs do not say whether `fs.lstat` reports a junction as a symbolic link: UNVERIFIED. Decision: the path guard does not rely on it. It also compares `realpath(path)` with `realpath(parent)` plus the name, which differs for any link or reparse point, and refuses when they differ.

### 8.3 Installing and starting `claude` on Windows

Source: https://code.claude.com/docs/en/setup

> "Run the install command from PowerShell or CMD. You do not need to run as Administrator."

> "After installation, launch `claude` from any terminal."

The docs list `Windows 10 1809+ or Windows Server 2019+` and "**Shell**: Bash, Zsh, PowerShell, or CMD." That `claude --agent <role>` works on Windows exactly as on macOS: UNVERIFIED (the flag is documented without a platform note; not run on Windows). The `.agentic-team/bin/<role>.cmd` launcher runs `claude --agent <role> %*` from the project root.

### 8.4 The user configuration folder

Source: https://code.claude.com/docs/en/env-vars (`CLAUDE_CONFIG_DIR` row):

> "Override the configuration directory (default: `~/.claude`). All settings, session history, and plugins are stored under this path."

Source: https://code.claude.com/docs/en/setup (Windows uninstall steps): `Remove-Item -Path "$env:USERPROFILE\.claude" -Recurse -Force`, so on Windows `~/.claude` is `%USERPROFILE%\.claude`. Decision: `--global` uses `CLAUDE_CONFIG_DIR` when it is set to an absolute path, otherwise `os.homedir()` plus `.claude`. The installer never reads `HOME` itself.

### 8.5 Which shell the Bash tool uses on Windows

Source: https://code.claude.com/docs/en/setup

> "**With Git for Windows**, Claude Code uses Git Bash for the Bash tool."

> "**Without Git for Windows**, Claude Code runs shell commands via the PowerShell tool."

Source: https://code.claude.com/docs/en/tools-reference: "When the tool is enabled, Claude treats PowerShell as the primary shell. The Bash tool remains available for POSIX scripts when Git Bash is installed."

Source: https://code.claude.com/docs/en/tools-reference: "The tool names are the exact strings you use in [...] subagent tool lists", and the tools table has the row "`PowerShell` | Executes PowerShell commands natively." Decision (the maintainer's): `ai-engineer` and `qa-engineer`, the two roles with `Bash`, also get `PowerShell`; no other role gets it, and the validator enforces that.

Source: https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_preference_variables?view=powershell-5.1: `$OutputEncoding` "Determines the character encoding method that PowerShell uses when piping data into native applications", and its default in Windows PowerShell 5.1 is an "`ASCIIEncoding` object". So the PowerShell recipe sets `$OutputEncoding = [System.Text.UTF8Encoding]::new($false)` first; otherwise non-ASCII text (Arabic, accents) would reach `board-append.mjs` as `?`.

Decision: the shell might be POSIX or PowerShell, so the board and lesson recipes no longer use shell built-ins. They call `.agentic-team/bin/board-append.mjs`, with the text on stdin (a quoted heredoc in POSIX shells, a single-quoted here-string in PowerShell). The PowerShell form has not been run: UNVERIFIED.

### 8.6 Node version

`npm view skills engines` (2026-12-01) prints `{ node: '>=22.20.0' }` for skills 1.9.1. The docs say the npm package of Claude Code "requires Node.js 22 or later" (https://code.claude.com/docs/en/setup); the native installer does not need Node.

Decision (the maintainer's): `package.json` sets `"engines": { "node": ">=20" }` for this repo's own code, which uses only long-standing Node APIs. Node 18 and 20 were not run locally (only Node 24); the Step 6 CI matrix runs Node 20 and 22. Before it runs any skill command, `install.mjs` checks the running Node against the skills CLI's `>=22.20.0`: on an older Node the files are still copied, the skill step is skipped with a warning, and the exit code is 1.

### 8.7 Long paths

Whether Node needs the `\\?\` prefix for paths over 260 characters on Windows: UNVERIFIED (no statement found in the Node fs docs). The installer does not add it.
