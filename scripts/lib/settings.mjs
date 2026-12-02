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
