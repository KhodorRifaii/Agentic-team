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

Update 2026-12-02: Node 20 reached end of life on 2026-04-30 ("end": "2026-04-30" for v20 in https://raw.githubusercontent.com/nodejs/Release/main/schedule.json, read 2026-12-02; v22 ends 2027-04-30, v24 2028-04-30). `engines` is now `>=22` and CI runs Node 22 and 24 (macOS: 22 only). Earlier decision (the maintainer's): `package.json` set `"engines": { "node": ">=20" }` for this repo's own code, which uses only long-standing Node APIs. Node 18 and 20 were not run locally (only Node 24); the Step 6 CI matrix runs Node 20 and 22. Before it runs any skill command, `install.mjs` checks the running Node against the skills CLI's `>=22.20.0`: on an older Node the files are still copied, the skill step is skipped with a warning, and the exit code is 1.

### 8.7 Long paths

Whether Node needs the `\\?\` prefix for paths over 260 characters on Windows: UNVERIFIED (no statement found in the Node fs docs). The installer does not add it.

## 9. Plugins (read 2026-12-02 for the plugin install route)

Sources: https://code.claude.com/docs/en/plugins-reference , https://code.claude.com/docs/en/plugin-marketplaces , https://code.claude.com/docs/en/plugins/components.md , https://code.claude.com/docs/en/plugins/publish.md , https://code.claude.com/docs/en/plugins/marketplace-reference.md , https://code.claude.com/docs/en/plugins/install.md , https://code.claude.com/docs/en/plugins/security.md , https://code.claude.com/docs/en/sub-agents.md

### 9.1 Manifest and marketplace files (confirmed)

> "Save the manifest at `.claude-plugin/plugin.json` under the plugin root. Put every other plugin file at the plugin root, not inside `.claude-plugin/`." (plugins-reference)

> "`name` is the only required key." (plugins-reference, Fields)

> "The file requires a `name`, an `owner`, and a `plugins` array." and "Each object in `plugins` is a plugin entry and needs a `name` and a `source`." (plugin-marketplaces)

> "To publish from the plugin's own repository, save the marketplace file beside `plugin.json` in `.claude-plugin/`, with one entry whose `source` is `"./"`, the repository root. Give the entry the same `name` as `plugin.json`" (publish)

Plugin names: "Starts with `claude-`, `anthropic-`, `anthropics-`, or `cc-plugin-`" is an error (plugins-reference, `name`); `agentic-team` is none of these. Marketplace names: letters, digits, `.`, `_` and `-`, starting with a letter or digit (marketplace-reference). The reserved list there (official names such as `claude-code-marketplace`, `claude-plugins-official`, `agent-skills`, `knowledge-work-plugins`; community names; `inline`, `builtin`, `skills-dir`, `synced`, `claude-plugin-test`; names starting with `claudeai-`; impersonating names) does not include `agentic-team-marketplace`.

### 9.2 Agents in a plugin (confirmed, except where marked)

> "`agents` | Path, or array of paths | Agent `.md` files. Directories aren't accepted. Replaces the default `agents/` scan" (plugins-reference, Fields)

> "To avoid the warning, set the key to a path inside that folder" (plugins-reference, how each key combines with its default location)

> "The name form is `<plugin>:<name>`, where `<name>` comes from the frontmatter `name` field, or from the file name when that field is missing." and "a file you list there loads without subfolder names" (components)

> "Ignored fields: `permissionMode`, `hooks`, `mcpServers`, and `initialPrompt`." (components). Our agents use `name`, `description`, `tools`, `model`, `effort` and `maxTurns` (see section 10).

> "For a plugin-provided subagent, you can pass only the agent name and Claude Code finds it:" and "If multiple plugins provide agents with the same name, pass the scoped name to disambiguate:" `claude --agent my-plugin:security-reviewer` (sub-agents)

Tested 2026-12-02 (Claude Code 2.1.334, see `docs/plugin-test.md`): the allow-list matches names literally. With bare names only, the plugin manager reported no agents it could start; with `agentic-team:<role>` names it listed the four roles and a `qa-engineer` round trip worked. The manager's list now holds both sets, and both routes passed one round trip. The sub-agents page explains the allow-list ("The `Agent(agent_type)` allowlist syntax applies only to an agent running as the main thread with `claude --agent`.") but says nothing about scoped plugin names, so this is from the test, not the docs.

### 9.3 Skills, paths and state (confirmed)

> "**Command name**: `/<plugin>:<directory>`, so `skills/review/SKILL.md` in `my-plugin` is `/my-plugin:review`." (components)

> "`${CLAUDE_PLUGIN_ROOT}` changes when the plugin updates, so don't write state there." (plugins-reference, Environment variables)

> "Skill, command, and agent content | Anywhere in the Markdown body" (where `${...}` resolves), and "The variables aren't present in the environment of commands Claude runs through the Bash tool" (plugins-reference). So a skill writes `${CLAUDE_PLUGIN_ROOT}` in its body and Claude Code substitutes the path.

Source: https://code.claude.com/docs/en/skills (frontmatter table, read 2026-12-02): "`disable-model-invocation` | No | Set to `true` to prevent Claude from automatically loading this skill. Use for workflows you want to trigger manually with `/name`." The init skill sets it, so only the human starts it.

### 9.4 Install commands and versions (confirmed)

> "Add the marketplace once: `claude plugin marketplace add your-org/your-marketplace`" and "Install the plugin: `claude plugin install deploy-helper@your-marketplace`" (publish)

> "Inside a session, `/plugin marketplace add ./my-marketplace` registers the marketplace the same way. `/plugin install my-first-plugin@my-marketplace` opens the plugin's details in the `/plugin` panel, where you install it." (plugin-marketplaces)

> "Or do both from inside a session: `/plugin install deploy-helper --marketplace your-org/your-marketplace`. Requires Claude Code v2.1.275 or later." (publish)

No minimum version is stated for the two-step `/plugin marketplace add` then `/plugin install <name>@<marketplace>` form; the README therefore names no version for it.

### 9.5 Security (confirmed)

> "A Claude Code plugin you install can execute arbitrary code on your machine with your user privileges." (plugins/security)

Update 2026-12-02: the plugin now ships one hook (`hooks/hooks.json`, the guardrail; see section 11). Earlier text: this plugin ships no hooks, no MCP servers, no `bin/` and no monitors, the parts that run code by themselves. Its agents and skills still enter Claude's context as instructions.

### 9.6 Read-only plugin commands (confirmed in `claude plugin --help`, 2.1.333)

`claude plugin validate [options] <path>` ("Validate a plugin or marketplace manifest, or the skills, agents, and commands in a directory"; options `--strict`, `--json`, `--profile directory`) and `claude plugin details <name>` ("Show a plugin's component inventory and projected token cost"; it needs an installed plugin).

### 9.7 `claude plugin validate` on this repo (2026-12-02, Claude Code 2.1.333; rerun after the prompt-engineer change)

`claude plugin validate .` and `claude plugin validate --strict .` from the repo root both exit 0. Full output of the `--strict` run (the repo path replaced with `<repo>`):

```text
Validating marketplace manifest: <repo>/.claude-plugin/marketplace.json

Provides:

  ❯ skills: agentic-team:agentic-team-init
  ❯ skills: agentic-team:assemble
  ❯ skills: agentic-team:new-agent
  ❯ agents: agentic-team:ai-engineer
  ❯ agents: agentic-team:manager
  ❯ agents: agentic-team:marketing-specialist
  ❯ agents: agentic-team:prompt-engineer
  ❯ agents: agentic-team:qa-engineer

Hosts not read for: skills (3)

Plugin directory checks for <repo>. The plugin directory is the catalog that plugins are submitted to; this is a subset of what it runs.

⚠ Found 1 plugin directory warning:

  ❯ .claude-plugin/plugin.json icon: No icon (ICON_MISSING). No icon found in the plugin. The validator looked for `icon` in plugin.json and for a file at .claude-plugin/icon.png or .svg, assets/icon.png or .svg, or a similar path.
    Fix: Add a square PNG to the plugin folder at .claude-plugin/icon.png, or set `icon` in plugin.json to the path of a square PNG or JPEG in the plugin: 512 to 2048 px on each side, under 2 MB. SVG and WebP are not accepted. That file may become the listing icon only once: the first time the plugin is saved or submitted in the developer portal. Adding or changing it later does not change the icon.

About these checks:

  ❯ This folder also holds a marketplace manifest. The plugin directory treats such a folder as a plugin, so these checks cover only the plugin in this folder. To check another plugin that the marketplace lists, run validate on that plugin's folder.

These plugin directory checks do not change the result below.

The directory also runs a safety scan and a policy review that this command does not.

✔ Validation passed
```

The icon warning is one of the checks for Anthropic's directory listing ("These plugin directory checks do not change the result below"). No icon was added: the listing is not planned, and the docs say the first icon becomes the listing icon only once. An earlier run also printed advice that the README had no marketplace install line; the README plugin section now has one.

Re-run on 2026-12-06 with Claude Code 2.1.337: `claude plugin validate --strict .` still exits 0. It now also lists the guardrail hook under "Provides" and prints two plugin-directory warnings: the same ICON_MISSING, and ARCHIVE_OS_METADATA_FILE for a `.DS_Store` file in the local folder. That file is not committed (`git ls-files` does not list it; `.gitignore` names it), so a git checkout does not contain it. With `--profile directory --strict` the command exits 1 on these two warnings. The `engines` pin stays at the tested 2.1.334: a validate run is not a functional test.

## 10. Model per job (read and tested 2026-12-02, Claude Code 2.1.334)

Source: https://code.claude.com/docs/en/sub-agents (Supported frontmatter fields; Choose a model).

- Frontmatter keys used here: `model` ("`sonnet`, `opus`, `haiku`, `fable`, a full model ID such as `claude-opus-5-5`, or `inherit`"), `effort` ("`low`, `medium`, `high`, `xhigh`, `max`; available levels depend on the model") and `maxTurns` ("Maximum number of agentic turns before the subagent stops"). The page also says Claude Code "silently ignores unrecognized field names", so the validator allows only the documented keys.
- Plugin subagents: "For security reasons, plugin subagents don't support the `hooks`, `mcpServers`, or `permissionMode` frontmatter fields." `model`, `effort` and `maxTurns` are not in that list.
- Model order, quoted: "1. The per-invocation `model` parameter, which Claude can pass when it starts the subagent. On an Agent tool call, the parameter takes a model alias, not a full model ID or `inherit`. 2. The `model` field in the subagent's definition, including `inherit` 3. The `CLAUDE_CODE_SUBAGENT_MODEL` environment variable 4. The main conversation's model".
- So `CLAUDE_CODE_SUBAGENT_MODEL` does NOT override the manager's choice or a role's `model` field: it only applies when neither is set. Every role here sets `model` (the manager and ai-engineer to `inherit`, which also ranks above the variable), so the variable has no effect on them. (From the docs; not tested live.)
- `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` changes that: https://code.claude.com/docs/en/env-vars says "Set to `1` to force one model onto subagents, teammates, and workflow agents" (Claude Code v2.1.257 or later). With it set, every role's `model` field and the manager's per-call choice are ignored, so the model-per-job routing is silently off. (From the docs; not tested live.)
- `CLAUDE_CODE_EFFORT_LEVEL` beats the `effort` field. The sub-agents page says `effort` "Overrides the session effort level, but not the `CLAUDE_CODE_EFFORT_LEVEL` environment variable", and the env-vars page says the variable "Takes precedence over `--effort`, `/effort`, and the `modelSettings` and `effortLevel` settings." (From the docs; not tested live.)

Live checks (headless `claude -p`, main session pinned to `claude-sonnet-5-5`, temp projects; models read from the stream's assistant messages and `modelUsage`):

| Run | Setup | Agent calls (`model` parameter) | Models that ran | Cost (CLI estimate) |
|---|---|---|---|---|
| L1 | project install, routing on, one task needing a builder and QA | ai-engineer `sonnet`, qa-engineer `opus` | ai-engineer `claude-sonnet-5-5`, qa-engineer `claude-opus-5-5` | USD 0.32 |
| L2 | same task, copies with `model: inherit` and no routing text | none | all `claude-sonnet-5-5` | USD 0.19 |
| L3 | plugin route (`--plugin-dir`), manager told to pass no `model` | qa-engineer: none | inferred from `modelUsage`: `claude-opus-5-5` appears next to the main session's `claude-sonnet-5-5`, so the role's `model: opus` most likely applied (the subagent's own messages were not in the stream) | USD 0.02 |

Results: WORKS: the manager passed a per-call `model`, and it overrode the role's own default (ai-engineer ran on `sonnet` although its file then said `opus`; after this test ai-engineer moved to `model: inherit`, so the human's session model sets the builder's default and the manager can still pick a tier). WORKS (inferred from `modelUsage`): a plugin agent's `model` field applied when no parameter was passed. The routed run cost more than the all-inherit run here, because QA ran on the strongest tier; one run each, not a measurement. UNVERIFIED: whether `effort` and `maxTurns` took effect (the stream does not show them).

## 11. Hooks: the guardrail (read and tested 2026-12-02, Claude Code 2.1.334)

Source: https://code.claude.com/docs/en/hooks.

- Role field: "`agent_type` | Agent name (for example, `\"Explore\"` or `\"security-reviewer\"`). Present when the session uses `--agent` or the hook fires inside a subagent. For subagents, the subagent's type takes precedence over the session's `--agent` value."
- Block: exit code 2 is a "Blocking error ... On events that can block, Claude Code stops the action. The message that comes with the block is your hook's stderr." For PreToolUse it "Blocks the tool call." Any other non-zero exit is a non-blocking error, so the guard uses exit 2. (The JSON `hookSpecificOutput.permissionDecision` form also exists; not used.)
- Inputs: Write and Edit carry `tool_input.file_path` ("Absolute path to the file"); Bash carries `tool_input.command`. The NotebookEdit field name (`notebook_path`) was not found on the page: UNVERIFIED; the guard reads `file_path` or `notebook_path`.
- Exec form: "Exec form runs when `args` is present ... There is no shell, so each `args` element is one argument exactly as written."
- Plugins: the plugin manifest reference says `hooks/hooks.json` is the default hook file, wrapped in a top-level `"hooks"` key, and that hook commands resolve `${CLAUDE_PLUGIN_ROOT}` "Anywhere in `command` and `args`". The sub-agents page says plugin subagents ignore `hooks` in their frontmatter, which is why the plugin uses `hooks/hooks.json`.

Live check (run G2: headless `claude -p --agent marketing-specialist`, project install in a temp folder, `--setting-sources project,local`): told to write `LAUNCH.md` at the project root, the Write call came back with "PreToolUse:Write hook error: ... Agentic-team guardrail: marketing-specialist may write only under <project>/drafts; refused: ..." and no file was written. So: WORKS: the project hook fired in `-p` mode in a folder that was never trusted interactively, `agent_type` was present for `--agent`, and `${CLAUDE_PROJECT_DIR}` was substituted inside `args`. In an earlier run (G1) the role refused on its own written rule and never called Write, so the hook did not need to act. No trust dialog appeared in `-p` mode; an interactive first run may show the workspace trust prompt (not tested). Not tested live: the plugin route's `hooks/hooks.json`, subagents started by the manager, Windows.
