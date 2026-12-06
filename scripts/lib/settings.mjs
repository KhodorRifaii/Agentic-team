// Merges the guardrail hook into a project's .claude/settings.json without touching
// anything else: other settings and other hooks stay, and a second run adds nothing.
export const GUARD_MATCHER = 'Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell';
export const PROJECT_GUARD_ARG = '${CLAUDE_PROJECT_DIR}/.agentic-team/bin/hooks/guard.mjs';
export const PLUGIN_GUARD_ARG = '${CLAUDE_PLUGIN_ROOT}/scripts/hooks/guard.mjs';

// Exec form (command + args, no shell), so a path with spaces stays one argument.
// The guard answers in milliseconds; without a timeout a hung run would hold the
// session for Claude Code's 600 s command default (and a timed-out PreToolUse hook
// does not block the call anyway).
export const GUARD_TIMEOUT = 10;
export function guardEntry(arg = PROJECT_GUARD_ARG) {
  return { matcher: GUARD_MATCHER, hooks: [{ type: 'command', command: 'node', args: [arg], timeout: GUARD_TIMEOUT }] };
}

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const hasGuard = (entry, arg) => isObj(entry) && Array.isArray(entry.hooks) && entry.hooks.some((h) => isObj(h) && Array.isArray(h.args) && h.args.includes(arg));

// text: the current file content, or null when there is no file.
// Returns { text, changed } or throws an Error with a message for the user.
export function mergeGuardHook(text, arg = PROJECT_GUARD_ARG) {
  let obj = {};
  if (text !== null && text.trim() !== '') {
    try { obj = JSON.parse(text); } catch { throw new Error('.claude/settings.json is not valid JSON; fix it, or use --no-hooks'); }
    if (!isObj(obj)) throw new Error('.claude/settings.json must hold a JSON object; fix it, or use --no-hooks');
  }
  if (obj.hooks !== undefined && !isObj(obj.hooks)) throw new Error('"hooks" in .claude/settings.json must be an object; fix it, or use --no-hooks');
  const hooks = obj.hooks || {};
  if (hooks.PreToolUse !== undefined && !Array.isArray(hooks.PreToolUse)) throw new Error('"hooks.PreToolUse" in .claude/settings.json must be an array; fix it, or use --no-hooks');
  const pre = hooks.PreToolUse || [];
  const i = pre.findIndex((e) => hasGuard(e, arg));
  if (i >= 0) {
    const ours = (h) => isObj(h) && Array.isArray(h.args) && h.args.includes(arg);
    const noTimeout = pre[i].hooks.some((h) => ours(h) && h.timeout === undefined);
    if (pre[i].matcher === GUARD_MATCHER && !noTimeout) return { text, changed: false };
    // an older install: keep the entry, update its matcher (for example to add PowerShell)
    // and give our handler the timeout; a timeout the user set stays
    const hooksOf = (e) => e.hooks.map((h) => (ours(h) && h.timeout === undefined ? { ...h, timeout: GUARD_TIMEOUT } : h));
    const updated = pre.map((e, j) => (j === i ? { ...e, matcher: GUARD_MATCHER, hooks: hooksOf(e) } : e));
    return { text: `${JSON.stringify({ ...obj, hooks: { ...hooks, PreToolUse: updated } }, null, 2)}\n`, changed: true };
  }
  const next = { ...obj, hooks: { ...hooks, PreToolUse: [...pre, guardEntry(arg)] } };
  return { text: `${JSON.stringify(next, null, 2)}\n`, changed: true };
}

// Codex: the shim's entry in the project's .codex/hooks.json (https://developers.openai.com/codex/hooks).
// Codex hook commands are shell strings run from the session cwd and no variable names the
// project, so the command holds the shim's absolute path in double quotes (one argument in
// sh and in cmd.exe). `Bash` covers shell commands and unified exec; `apply_patch` file edits.
export const CODEX_MATCHER = 'Bash|apply_patch';

// null when the path holds a character that a quoted shell string would change or end; off
// Windows that includes a backslash (sh changes \\ inside double quotes; cmd.exe leaves it).
export function codexHookCommand(absScript, platform = process.platform) {
  if (/["%$`!\r\n]/.test(absScript)) return null;
  if (platform !== 'win32' && absScript.includes('\\')) return null;
  return `node "${absScript}"`;
}

export function codexEntry(command) {
  return { matcher: CODEX_MATCHER, hooks: [{ type: 'command', command, commandWindows: command, timeout: 10, statusMessage: 'Agentic-team guardrail' }] };
}

// Ours only in the exact form codexHookCommand writes; a command that merely mentions the path is the user's.
const OURS = /^node "[^"]*[\\/]\.agentic-team[\\/]bin[\\/]hooks[\\/]codex-hook\.mjs"$/;
const isOurs = (h) => isObj(h) && typeof h.command === 'string' && OURS.test(h.command);

// Same contract as mergeGuardHook: other keys and hooks stay; a second run changes nothing;
// an entry from an older install (the project moved, or an older matcher) is updated in place;
// a user hook is never rewritten and its matcher never widened.
export function mergeCodexHook(text, command) {
  const where = '.codex/hooks.json';
  let obj = {};
  if (text !== null && text.trim() !== '') {
    try { obj = JSON.parse(text); } catch { throw new Error(`${where} is not valid JSON; fix it, or use --no-hooks`); }
    if (!isObj(obj)) throw new Error(`${where} must hold a JSON object; fix it, or use --no-hooks`);
  }
  if (obj.hooks !== undefined && !isObj(obj.hooks)) throw new Error(`"hooks" in ${where} must be an object; fix it, or use --no-hooks`);
  const hooks = obj.hooks || {};
  if (hooks.PreToolUse !== undefined && !Array.isArray(hooks.PreToolUse)) throw new Error(`"hooks.PreToolUse" in ${where} must be an array; fix it, or use --no-hooks`);
  const pre = hooks.PreToolUse || [];
  const want = codexEntry(command);
  const i = pre.findIndex((e) => isObj(e) && Array.isArray(e.hooks) && e.hooks.some(isOurs));
  let next;
  if (i < 0) next = [...pre, want];
  else if (pre[i].hooks.every(isOurs)) {
    // our own entry: unchanged when it already matches, else updated in place (moved project, older matcher)
    const e = pre[i];
    if (e.matcher === CODEX_MATCHER && e.hooks.length === 1 && e.hooks[0].command === command && e.hooks[0].commandWindows === command) return { text, changed: false };
    next = pre.map((x, j) => (j === i ? { ...e, matcher: CODEX_MATCHER, hooks: [{ ...e.hooks[0], command, commandWindows: command }] } : x));
  } else {
    // our handler shares an entry with the user's hooks: take ours out (their matcher stays) and add our own entry
    next = pre.map((x, j) => (j === i ? { ...x, hooks: x.hooks.filter((h) => !isOurs(h)) } : x));
    next.push(want);
  }
  return { text: `${JSON.stringify({ ...obj, hooks: { ...hooks, PreToolUse: next } }, null, 2)}\n`, changed: true };
}
