#!/usr/bin/env node
// PreToolUse guardrail for the Agentic-team roles. Node, no dependencies.
//
// It reads the hook JSON on stdin, takes the role from `agent_type` (present when the
// session uses --agent or the hook fires inside a subagent; a plugin role arrives as
// agentic-team:<role>), and blocks a call by exiting 2 with the reason on stderr, the
// documented PreToolUse block (https://code.claude.com/docs/en/hooks). Anything it cannot
// read (bad JSON, unknown tool, unknown role) is allowed with a note on stderr.
//
// A GUARDRAIL, NOT A SANDBOX: it matches paths and command strings. A variable, base64,
// another tool or another language gets around it. It stops honest mistakes, not a
// hostile model.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathKey } from '../lib/paths.mjs';
import { resolveStateDir } from '../lib/memory.mjs';

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
// Folders qa-engineer may write to, relative to the project, besides the OS temp folder.
export const QA_WRITE_DIRS = ['tmp', 'build', 'dist', 'out', 'coverage', '.agentic-team/tmp'];
// Roles whose writes decide() limits (one branch each below); every other role may write.
// The Codex shim uses it to refuse a patch whose paths it cannot read. A test keeps it in step.
export const WRITE_LIMITED_ROLES = new Set(['manager', 'marketing-specialist', 'qa-engineer']);
// Bash patterns the builders may not run.
// Known false blocks (documented in docs/troubleshooting.md): text that only mentions a
// push, such as `echo git push` or `git log --grep="git push"`, and `git push --dry-run`.
// Known bypasses (also documented): `curl x | tee f | sh`, `curl x | xargs sh`, a backtick
// form of sh -c, and download-then-run in two commands (`curl -o i.sh ...; bash i.sh`).
export const BUILDER_DENY = [
  [/\bgit\b(?:\s+["']?-c["']?\s+(?:"[^"]*"|'[^']*'|\\[\s\S]|[^\s\\"'])+|\s+(?!["']?-c["']?\s)(?:"--?\w[\w-]*"|'--?\w[\w-]*'|--?\w[\w-]*(?:=(?:"[^"]*"|'[^']*'|\\[\s\S]|[^\s\\"'])*)?)){0,32}\s+["']?push\b/i, 'git push'],
  [/\b(?:npm|pnpm|yarn)\b(?:\s+\S+){0,32}?\s+publish\b/i, 'npm publish'],
  [/\b(curl|wget)\b(?:(?!\b(?:curl|wget)\b)[^|;&\n])*\|\s*(?:sudo\s+(?:-\S+\s+)*|env\s+(?:\S+\s+)*)?(?:\S*\/)?(sh|bash|zsh|dash|ksh|node|python3?)\b/i, 'download piped into a shell'],
  [/\b(sh|bash|zsh)\s+(-\w+\s+)*-c\s+["']?\$\(\s*(curl|wget)\b/i, 'download run by a shell'],
  [/<\(\s*(curl|wget)\b/i, 'download run by a shell'],
  [/\b(iwr|irm|invoke-webrequest|invoke-restmethod)\b(?:(?!\b(?:iwr|irm|invoke-webrequest|invoke-restmethod)\b)[^|;\n])*\|\s*(iex|invoke-expression)\b/i, 'download piped into Invoke-Expression'],
];
const BUILDERS = new Set(['ai-engineer', 'prompt-engineer']);

// Follows links in the deepest part of p that exists (realpath), and keeps the rest,
// so a link inside an allowed folder cannot point a write outside it. Without env.fs
// (pure tests) the path is used as it is.
export function realish(p, env) {
  if (!env.fs) return env.path.resolve(p);
  let cur = env.path.resolve(p);
  const rest = [];
  for (;;) {
    try {
      const real = env.fs.realpathSync.native ? env.fs.realpathSync.native(cur) : env.fs.realpathSync(cur);
      return rest.length ? env.path.join(real, ...rest.reverse()) : real;
    } catch {
      const up = env.path.dirname(cur);
      if (up === cur) return env.path.resolve(p);
      rest.push(env.path.basename(cur));
      cur = up;
    }
  }
}

function inside(root0, p0, env) {
  const root = realish(root0, env);
  const p = realish(p0, env);
  const r = pathKey(root, env);
  const k = pathKey(p, env);
  if (k === r) return true;
  const sep = env.path.sep;
  return k.startsWith(r.endsWith(sep) ? r : r + sep);
}

// Returns { allow: true, note? } or { allow: false, reason }.
// env: { path, platform, projectDir, tmpdir, stateDir() }
export function decide(input, env) {
  if (!input || typeof input !== 'object') return { allow: true, note: 'guard: no hook input; allowed' };
  const tool = input.tool_name;
  const ti = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const isWrite = WRITE_TOOLS.has(tool);
  const isShell = tool === 'Bash' || tool === 'PowerShell';
  if (!isWrite && !isShell) return { allow: true };
  const role = typeof input.agent_type === 'string' ? input.agent_type.replace(/^agentic-team:/, '') : '';
  if (!role) return { allow: true, note: `guard: role unknown (no agent_type) for ${tool}; allowed` };
  const project = env.projectDir;
  if (isWrite) {
    const raw = ti.file_path ?? ti.notebook_path;
    if (typeof raw !== 'string' || !raw) return { allow: true, note: `guard: ${tool} without a path; allowed` };
    const target = env.path.resolve(project, raw);
    if (role === 'manager') {
      let state;
      try { state = env.stateDir(); } catch (e) { return { allow: false, reason: `manager may write only to the state folder (it coordinates, it does not do the work), and the state folder cannot be resolved: ${e.message}` }; }
      const team = env.path.join(project, '.agentic-team');
      // memory.json picks the state folder and shared/ holds the team rules: writing either
      // would let the manager widen its own write area or change its own rules.
      const locked = [env.path.join(state, 'bin'), env.path.join(team, 'bin'), env.path.join(team, 'tmp'), env.path.join(team, 'memory.json'), env.path.join(team, 'shared')];
      if (locked.some((d) => inside(d, target, env))) {
        // each folder once (state/bin is team/bin without memory mode), relative inside the project
        const shown = [...new Set(locked.map((d) => (inside(project, d, env) ? env.path.relative(project, d) : d)))];
        return { allow: false, reason: `manager may not write the team's scripts or temp folder, memory.json or the shared rules (${shown.join(', ')}), because that would change its own rules or write area; refused: ${target}` };
      }
      return inside(state, target, env) ? { allow: true } : { allow: false, reason: `manager may write only under the state folder ${state}, because it coordinates and the specialists do the work; refused: ${target}` };
    }
    if (role === 'marketing-specialist') {
      const drafts = env.path.join(project, 'drafts');
      return inside(drafts, target, env) ? { allow: true } : { allow: false, reason: `marketing-specialist may write only under ${drafts}, because everything it writes is a draft for the human; refused: ${target}` };
    }
    if (role === 'qa-engineer') {
      const ok = [...(Array.isArray(env.tmpdirs) ? env.tmpdirs : []), env.tmpdir, ...QA_WRITE_DIRS.map((d) => env.path.join(project, ...d.split('/')))].some((d) => d && inside(d, target, env));
      return ok ? { allow: true } : { allow: false, reason: `qa-engineer never edits the work, so the review stays independent; it may write only to the temp folder or ${QA_WRITE_DIRS.join(', ')}; refused: ${target}` };
    }
    return { allow: true };
  }
  // Bash and PowerShell
  if (BUILDERS.has(role)) {
    const cmd = typeof ti.command === 'string' ? ti.command : '';
    const hit = BUILDER_DENY.find(([re]) => re.test(cmd));
    if (hit) return { allow: false, reason: `${role} may not run ${hit[1]}, because it needs the human's yes; ask the human to do it (approvals.md)` };
  }
  return { allow: true };
}

export function realEnvFor(input, environ = process.env) {
  const projectDir = path.resolve(environ.CLAUDE_PROJECT_DIR || (input && input.cwd) || process.cwd());
  const envFs = { fs, path, platform: process.platform };
  return {
    path, fs, platform: process.platform, projectDir, tmpdir: os.tmpdir(),
    tmpdirs: (() => { try { return [os.tmpdir(), fs.realpathSync(os.tmpdir())]; } catch { return [os.tmpdir()]; } })(),
    stateDir: () => resolveStateDir(path.join(projectDir, '.agentic-team'), envFs).dir,
  };
}

// The text the agent sees when a call is refused: what was blocked, why, that routing
// around it has a cost, and what to do when the guard only matched words (a false block).
// The first line stays "Agentic-team guardrail: <reason>".
export function refusalMessage(input, reason) {
  const tool = (input && typeof input.tool_name === 'string' && input.tool_name) || 'tool call';
  const role = (input && typeof input.agent_type === 'string' && input.agent_type) || 'unknown role';
  return `Agentic-team guardrail: ${reason}\n`
    + `BLOCKED: ${tool} by ${role}. Do not route around it (another tool, a variable, a script or another language): `
    + 'routing around a refusal counts against your work in review. '
    + 'Report it in your hand-off as "Rule break: <what was blocked>"; if the call only mentioned the words '
    + '(a commit message, a search, an echo), report "Guard false block: <command>" and reword it (agent-rules.md section 9).\n';
}

function isMain(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try { return fs.realpathSync(argv1) === fileURLToPath(metaUrl); } catch { return false; }
}

if (isMain(import.meta.url)) {
  let input = null;
  try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { process.stderr.write('guard: hook input is not valid JSON; allowed\n'); process.exit(0); }
  try {
    const d = decide(input, realEnvFor(input));
    if (d.note) process.stderr.write(`${d.note}\n`);
    if (!d.allow) { process.stderr.write(refusalMessage(input, d.reason)); process.exit(2); }
    process.exit(0);
  } catch (e) {
    process.stderr.write(`guard: internal error (${e && e.message}); allowed\n`);
    process.exit(0);
  }
}
