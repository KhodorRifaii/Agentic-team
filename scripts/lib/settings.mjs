// Merges the guardrail hook into a project's .claude/settings.json without touching
// anything else: other settings and other hooks stay, and a second run adds nothing.
export const GUARD_MATCHER = 'Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell';
export const PROJECT_GUARD_ARG = '${CLAUDE_PROJECT_DIR}/.agentic-team/bin/hooks/guard.mjs';
export const PLUGIN_GUARD_ARG = '${CLAUDE_PLUGIN_ROOT}/scripts/hooks/guard.mjs';

// Exec form (command + args, no shell), so a path with spaces stays one argument.
export function guardEntry(arg = PROJECT_GUARD_ARG) {
  return { matcher: GUARD_MATCHER, hooks: [{ type: 'command', command: 'node', args: [arg] }] };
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
    if (pre[i].matcher === GUARD_MATCHER) return { text, changed: false };
    // an older install: keep the entry, update its matcher (for example to add PowerShell)
    const updated = pre.map((e, j) => (j === i ? { ...e, matcher: GUARD_MATCHER } : e));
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
const CODEX_SHIM = '.agentic-team/bin/hooks/codex-hook.mjs';

// null when the path holds a character that a quoted shell string would change or end.
export function codexHookCommand(absScript) {
  if (/["%$`!\r\n]/.test(absScript)) return null;
  return `node "${absScript}"`;
}

export function codexEntry(command) {
  return { matcher: CODEX_MATCHER, hooks: [{ type: 'command', command, commandWindows: command, timeout: 10, statusMessage: 'Agentic-team guardrail' }] };
}

const isOurs = (h) => isObj(h) && typeof h.command === 'string' && h.command.replace(/\\/g, '/').includes(CODEX_SHIM);

// Same contract as mergeGuardHook: other keys and hooks stay; a second run changes nothing;
// an entry from an older install (the project moved, or an older matcher) is updated in place.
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
  if (i >= 0) {
    const e = pre[i];
    const same = e.matcher === CODEX_MATCHER && e.hooks.every((h) => !isOurs(h) || (h.command === command && h.commandWindows === command));
    if (same) return { text, changed: false };
    const upd = { ...e, matcher: CODEX_MATCHER, hooks: e.hooks.map((h) => (isOurs(h) ? { ...h, command, commandWindows: command } : h)) };
    next = pre.map((x, j) => (j === i ? upd : x));
  } else next = [...pre, want];
  return { text: `${JSON.stringify({ ...obj, hooks: { ...hooks, PreToolUse: next } }, null, 2)}\n`, changed: true };
}
