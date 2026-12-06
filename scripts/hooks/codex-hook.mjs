#!/usr/bin/env node
// Codex PreToolUse shim around the guardrail (guard.mjs). Node, no dependencies.
//
// Codex sends one JSON object on stdin (https://developers.openai.com/codex/hooks):
// `tool_name` is `Bash` for shell commands and unified exec, `apply_patch` for file edits,
// and both put their input in `tool_input.command`. This shim turns that into the inputs
// decide() reads (Bash, or one Write per file the patch touches) and blocks by exiting 2
// with the reason on stderr, which the Codex docs list as a PreToolUse block.
//
// The Codex docs list `agent_type` only for SubagentStart and SubagentStop. The 0.171.0
// release schema has an optional `agent_type` in PreToolUse too, and its source fills it with
// a spawned subagent's role (or `default`); the main thread sends none, so a role run as
// Codex's main session is never enforced. UNVERIFIED live: not run in Codex, and whether the
// role equals the agent file's `name`. Without `agent_type` every call is allowed with a note,
// as in a plain Claude session. Same failure policy as guard.mjs:
// anything unreadable is allowed (fail open).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide, realEnvFor, refusalMessage, WRITE_LIMITED_ROLES } from './guard.mjs';

const HEADER = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/;
// Codex trims each patch line with Rust's trim() (Unicode White_Space: JS \s plus U+0085)
// before it matches a header, so an indented header is still applied: read it the same way.
const TRIM = /^[\s\u0085]+|[\s\u0085]+$/g;

// File paths named by an apply_patch text, in order.
export function patchPaths(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = HEADER.exec(line.replace(TRIM, ''));
    if (m && m[1].replace(TRIM, '')) out.push(m[1].replace(TRIM, ''));
  }
  return out;
}

// The command text of a Codex Bash call: a string, a list of strings (joined with spaces),
// or `cmd` (unified exec, UNVERIFIED field name); '' otherwise.
function bashCommand(ti) {
  if (typeof ti.command === 'string') return ti.command;
  if (Array.isArray(ti.command) && ti.command.every((x) => typeof x === 'string')) return ti.command.join(' ');
  if (typeof ti.cmd === 'string') return ti.cmd;
  return '';
}
// A patch inside a shell command: Codex 0.171.0 applies `apply_patch` run through the shell
// and sends only the Bash hook for it (read in its source, not in the docs).
const PATCH_IN_SHELL = /\*\*\* Begin Patch/;
// ...and only when the command also names the tool, so a grep for the marker is not a patch.
const APPLY_PATCH_WORD = /\b(?:apply_patch|applypatch)\b/;
const cwdOf = (input) => (typeof input.cwd === 'string' && input.cwd ? input.cwd : null);
// The one script shape Codex 0.171.0 intercepts (apply-patch/src/invocation.rs): a single
// statement `[cd <dir> &&] apply_patch <<EOF ... EOF`. Any other shell form that names the
// tool runs Codex's real apply_patch (on PATH) from wherever the shell is, which this shim
// cannot know, so for those the base is undefined (refused for write-limited roles).
const SOLE_PATCH = /^\s*(?:cd\s+(?:"([^"]*)"|'([^']*)'|([^\s;&|<>()"'`$\\]+))\s*&&\s*)?(?:apply_patch|applypatch)\s*<<-?\s*(["']?)([A-Za-z_]\w*)\4[ \t]*\n([\s\S]*)\n[ \t]*\5[ \t]*\n?\s*$/;
function shellScript(ti) {
  if (Array.isArray(ti.command) && ti.command.length === 3 && ti.command.every((x) => typeof x === 'string')
    && /^(?:.*[\\/])?(?:ba|z)?sh$/.test(ti.command[0]) && /^-l?c$/.test(ti.command[1])) return ti.command[2];
  if (typeof ti.command === 'string') return ti.command;
  if (typeof ti.cmd === 'string') return ti.cmd;
  return null;
}
// The folder a patch's relative paths start from: the Codex cwd (null if none) for the
// apply_patch tool, `[apply_patch, body]` or the sole heredoc; the cwd plus a readable `cd`
// target; or undefined for any other shell form, or a target the shell must read ($,
// backtick, backslash, ~, glob).
function patchBase(input, ti, p) {
  const cwd = cwdOf(input);
  if (input.tool_name !== 'Bash') return cwd;
  if (Array.isArray(ti.command) && ti.command.length === 2 && /^(?:apply_patch|applypatch)$/.test(ti.command[0])) return cwd;
  const script = shellScript(ti);
  const m = typeof script === 'string' ? SOLE_PATCH.exec(script) : null;
  if (!m) return undefined;
  if (m[6].split(/\r?\n/).some((l) => l.trim() === m[5])) return undefined; // a second statement after the heredoc
  const dir = m[1] ?? m[2] ?? m[3];
  if (dir === undefined) return cwd;
  if (m[1] !== undefined && /[$`\\]/.test(m[1])) return undefined; // a double-quoted target can still expand
  if (/[~*?[]/.test(dir)) return undefined;
  if (p.isAbsolute(dir)) return dir;
  return cwd ? p.resolve(cwd, dir) : undefined;
}

// The patch text a call carries: apply_patch's input, or a Bash command holding a patch; else null.
function patchText(input, ti) {
  if (input.tool_name === 'apply_patch') return typeof ti.command === 'string' ? ti.command : '';
  if (input.tool_name === 'Bash') { const c = bashCommand(ti); return PATCH_IN_SHELL.test(c) && APPLY_PATCH_WORD.test(c) ? c : null; }
  return null;
}

const roleOf = (input) => (typeof input.agent_type === 'string' && input.agent_type ? input.agent_type : undefined);
const withRole = (obj, role) => (role === undefined ? obj : { ...obj, agent_type: role });

// Codex PreToolUse input -> the guard inputs decide() reads ([] for tools the guard ignores).
export function toGuardInputs(input, p = path) {
  if (!input || typeof input !== 'object') return [];
  const ti = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const role = roleOf(input);
  const writes = (text) => {
    const cwd = patchBase(input, ti, p);
    const files = patchPaths(text);
    if (!files.length || cwd === undefined) return [withRole({ tool_name: 'Write', tool_input: {} }, role)];
    return files.map((f) => withRole({ tool_name: 'Write', tool_input: { file_path: cwd && !p.isAbsolute(f) ? p.resolve(cwd, f) : f } }, role));
  };
  if (input.tool_name === 'Bash') {
    const command = bashCommand(ti);
    const text = patchText(input, ti);
    return [withRole({ tool_name: 'Bash', tool_input: { command } }, role), ...(text === null ? [] : writes(text))];
  }
  if (input.tool_name === 'apply_patch') return writes(patchText(input, ti));
  return [];
}

// { allow, reason?, notes[] }: the first refusal wins.
export function decideCodex(input, env) {
  if (!input || typeof input !== 'object') return { allow: true, notes: ['codex-hook: no hook input; allowed'] };
  const role = (roleOf(input) || '').replace(/^agentic-team:/, '');
  const notes = [];
  const ti = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const text = patchText(input, ti);
  if (text !== null && WRITE_LIMITED_ROLES.has(role)) {
    if (!patchPaths(text).length || patchBase(input, ti, env.path) === undefined) return { allow: false, reason: `${role} may not apply a patch whose file paths cannot be read`, notes };
  }
  for (const gi of toGuardInputs(input, env.path)) {
    const d = decide(gi, env);
    if (d.note) notes.push(d.note);
    if (!d.allow) return { allow: false, reason: d.reason, notes };
  }
  return { allow: true, notes };
}

// The project: the nearest folder at or above the Codex cwd that holds an installed shim
// (a linked git worktree, where Codex may run the main checkout's hook, or a copy of the
// project). Else the folder the installer put this file in (<project>/.agentic-team/bin/hooks/).
// Run from anywhere else (the repo copy, by hand): the cwd, as guard.mjs does.
// A candidate inside any `.agentic-team` folder or inside one of `exclude` (the installed
// project's state folder) is skipped: a role that may write there could plant an install
// with its own memory.json and so choose its own limits.
export function projectDirFor(scriptPath, input, p = path, f = fs, exclude = []) {
  const inside = (d, root) => { const r = p.relative(root, d); return r === '' || (!r.startsWith('..') && !p.isAbsolute(r)); };
  if (input && typeof input.cwd === 'string' && p.isAbsolute(input.cwd)) {
    for (let d = p.resolve(input.cwd); ; d = p.dirname(d)) {
      const planted = d.split(p.sep).includes('.agentic-team') || exclude.some((x) => x && inside(d, x));
      try { if (!planted && f.statSync(p.join(d, '.agentic-team', 'bin', 'hooks', 'codex-hook.mjs')).isFile()) return d; } catch { /* keep looking */ }
      if (p.dirname(d) === d) break;
    }
  }
  const hooks = p.dirname(scriptPath);
  const bin = p.dirname(hooks);
  const team = p.dirname(bin);
  if (p.basename(hooks) === 'hooks' && p.basename(bin) === 'bin' && p.basename(team) === '.agentic-team') return p.dirname(team);
  return p.resolve((input && typeof input.cwd === 'string' && input.cwd) || process.cwd());
}

function isMain(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try { return fs.realpathSync(argv1) === fileURLToPath(metaUrl); } catch { return false; }
}

if (isMain(import.meta.url)) {
  let input = null;
  try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { process.stderr.write('codex-hook: hook input is not valid JSON; allowed\n'); process.exit(0); }
  try {
    const script = fileURLToPath(import.meta.url);
    // the installed project's state folder (memory mode may put it outside the project)
    const home = projectDirFor(script, {});
    const exclude = [];
    try { exclude.push(realEnvFor(input, { CLAUDE_PROJECT_DIR: home }).stateDir()); } catch { /* none readable: nothing more to skip */ }
    const project = projectDirFor(script, input, path, fs, exclude);
    const d = decideCodex(input, realEnvFor(input, { CLAUDE_PROJECT_DIR: project }));
    for (const n of d.notes) process.stderr.write(`${n}\n`);
    if (!d.allow) { process.stderr.write(refusalMessage(input, d.reason)); process.exit(2); }
    process.exit(0);
  } catch (e) {
    process.stderr.write(`codex-hook: internal error (${e && e.message}); allowed\n`);
    process.exit(0);
  }
}
