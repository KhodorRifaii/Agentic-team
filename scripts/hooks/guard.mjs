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

// No real path is longer than this; a longer one is refused before any file system walk
// (realish() walks up one folder per step, which is slow on a very deep path, and a hook
// that times out lets the call through).
const MAX_PATH = 4096;

function inside(root0, p0, env) {
  if (String(p0).length > MAX_PATH || String(root0).length > MAX_PATH) return false;
  const root = realish(root0, env);
  const p = realish(p0, env);
  const r = pathKey(root, env);
  const k = pathKey(p, env);
  if (k === r) return true;
  const sep = env.path.sep;
  return k.startsWith(r.endsWith(sep) ? r : r + sep);
}

// ---- QA shell rule ----
// qa-engineer has a shell (Bash, PowerShell) but no Write or Edit tool, so its shell is the
// only way it could change the work. qaShellWrites() reads a command the way a shell would,
// in one linear pass (quotes, escapes, heredoc bodies, comments, `;` `&&` `||` `|` `&`, `( )`),
// and returns the files it obviously writes (redirects, sed -i, tee, cp, mv, rm, touch,
// mkdir, truncate, ln, chmod, dd of=, curl -o, wget -O, find -delete, perl -i, the PowerShell file
// cmdlets and Invoke-WebRequest -OutFile) and the git
// subcommands that change the work tree, index, history or remote. It follows `cd` and reads
// the string of `sh -c`, `eval`, `pwsh -Command`, `$(...)` and backticks (two levels deep).
// Still a guardrail: a target in a variable or `$(...)`, a script, another language
// (`node -e`, `python -c`), `xargs` or `find -exec`, or a command it does not know gets past it.
const REDIR_OUT = new Set(['>', '>>', '>|', '&>', '&>>', '>&', '<>']);
const MAX_BASE = 4096; // a longer cd path is treated as unknown (keeps a cd chain linear)

// Skips heredoc bodies. An unquoted heredoc (<<EOF) expands `$(...)` and backticks, so those
// go to subs and are checked as commands; a quoted one (<<'EOF') is plain text.
function skipHeredocs(s, i, pending, subs) {
  let pos = i;
  while (pending.length) {
    const { tag: tag0, quoted } = pending.shift();
    const tag = tag0.trim();
    for (;;) {
      if (pos >= s.length) { pending.length = 0; return s.length; }
      const nl = s.indexOf('\n', pos);
      const end = nl === -1 ? s.length : nl;
      const raw = s.slice(pos, end);
      const line = raw.trim();
      pos = end + 1;
      if (line === tag) break;
      if (!quoted) {
        for (let k = 0; k < raw.length;) {
          if (raw[k] === '\\') k += 2;
          else if (raw[k] === '`' || (raw[k] === '$' && raw[k + 1] === '(')) k = takeSub(raw, k, subs);
          else k++;
        }
      }
    }
  }
  return Math.min(pos, s.length);
}

// A command substitution at s[i] (`$(...)` or a backtick pair): its text goes to subs, so the
// caller checks it as a command too; `$((...))` is arithmetic and is skipped. Returns the
// index after it. One forward pass: the closing `)` is found by counting parentheses.
// Quotes and escapes inside are skipped, so a quoted parenthesis does not end it early.
// An unclosed one sets subs.lost: the guard cannot tell where it ends.
function takeSub(s, i, subs) {
  if (s[i] === '`') {
    const j = s.indexOf('`', i + 1);
    if (j === -1) subs.lost = true;
    const end = j === -1 ? s.length : j;
    subs.push(s.slice(i + 1, end));
    return end + 1;
  }
  const arith = s[i + 2] === '(';
  let depth = 0;
  let j = i + 1;
  for (; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === "'") { const e = s.indexOf("'", j + 1); if (e === -1) { j = s.length; break; } j = e; continue; }
    if (c === '"') { for (j++; j < s.length && s[j] !== '"'; j++) if (s[j] === '\\') j++; continue; }
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) break;
  }
  if (j >= s.length) subs.lost = true;
  if (!arith) subs.push(s.slice(i + 2, j));
  return j + 1;
}

// mode: 'sh' (POSIX shell), 'win' (Git Bash on Windows: an unquoted backslash is a path
// separator, not an escape) or 'ps' (PowerShell: backtick escapes, backslash is literal).
// Words: { v, dyn (has $ or a backtick substitution), q (had quotes) }; operators: { op }.
function lexShell(s, mode, subs = []) {
  const out = [];
  const n = s.length;
  const pending = [];
  let wantTag = false;
  let w = null;
  let i = 0;
  const word = () => (w || (w = { v: '', dyn: false, q: false }));
  const flush = () => {
    if (!w) return;
    if (wantTag) { pending.push({ tag: w.v, quoted: w.q }); wantTag = false; } else out.push(w);
    w = null;
  };
  const escOut = mode === 'sh' ? '\\' : mode === 'ps' ? '`' : null;
  const escIn = mode === 'ps' ? '`' : '\\';
  while (i < n) {
    const c = s[i];
    if ((c === '\\' && mode !== 'ps') || (c === '`' && mode === 'ps')) {
      if (s[i + 1] === '\n') { i += 2; continue; } // line continuation
    }
    if (c === escOut) { if (i + 1 < n) word().v += s[i + 1]; i += 2; continue; }
    if (mode === 'ps' && c === '@' && !w && (s[i + 1] === "'" || s[i + 1] === '"') && (s[i + 2] === '\n' || s[i + 2] === '\r')) {
      const close = s.indexOf(`\n${s[i + 1]}@`, i + 2); // here-string: the closing '@ or "@ starts a line
      const end = close === -1 ? n : close;
      out.push({ v: s.slice(i + 3, end), dyn: s[i + 1] === '"', q: true });
      i = close === -1 ? n : close + 3;
      continue;
    }
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      const end = j === -1 ? n : j;
      word().v += s.slice(i + 1, end);
      w.q = true;
      i = end + 1;
      continue;
    }
    if (c === '"') {
      word().q = true;
      i++;
      while (i < n && s[i] !== '"') {
        const d = s[i];
        if (d === escIn && i + 1 < n && (mode === 'ps' || '$`"\\\n'.includes(s[i + 1]))) { w.v += s[i + 1]; i += 2; continue; }
        if (mode !== 'ps' && (d === '`' || (d === '$' && s[i + 1] === '('))) { i = takeSub(s, i, subs); w.dyn = true; continue; }
        if (d === '$') w.dyn = true;
        w.v += d;
        i++;
      }
      i++;
      continue;
    }
    if (mode !== 'ps' && (c === '`' || (c === '$' && s[i + 1] === '('))) { word().dyn = true; i = takeSub(s, i, subs); continue; }
    if (c === '$' || c === '`') { word().dyn = true; w.v += c; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { flush(); i++; continue; }
    if (c === '#' && !w) { const j = s.indexOf('\n', i); i = j === -1 ? n : j; continue; }
    if (c === '\n') {
      flush();
      out.push({ op: '\n' });
      i++;
      if (pending.length) i = skipHeredocs(s, i, pending, subs);
      continue;
    }
    if (c === '>' || c === '<' || c === '&' || c === '|' || c === ';' || c === '(' || c === ')') {
      if (c === '>' && w && !w.q && (w.v === '*' || /^\d+$/.test(w.v))) w = null; // a file descriptor: 2>, *>
      flush();
      const r = s.slice(i, i + 3);
      let op = c;
      if (c === '>') op = r.startsWith('>>') ? '>>' : r.startsWith('>|') ? '>|' : r.startsWith('>&') ? '>&' : '>';
      else if (c === '<') op = r === '<<<' ? '<<<' : r.startsWith('<<') ? '<<' : r.startsWith('<&') ? '<&' : r.startsWith('<>') ? '<>' : '<';
      else if (c === '&') op = r === '&>>' ? '&>>' : r.startsWith('&>') ? '&>' : r.startsWith('&&') ? '&&' : '&';
      else if (c === '|') op = r.startsWith('||') ? '||' : '|';
      i += op.length;
      if (c === '|' && s[i] === '&') i++;
      if (c === ';' && (s[i] === ';' || s[i] === '&')) i++;
      if (op === '<<') { if (s[i] === '-') i++; wantTag = true; continue; }
      out.push({ op });
      continue;
    }
    word().v += c;
    i++;
  }
  flush();
  return out;
}

const DEVICES = new Set(['/dev/null', '/dev/stdout', '/dev/stderr', '/dev/tty', 'nul', 'con', '-']);
// `~` and `~/x` expanded with the home folder; null when it cannot be: no home known, or
// another unquoted ~ form (~user, ~+, ~- are other folders the guard does not know).
function tilde(w, res, p) {
  const v = w.v;
  if (w.q || v[0] !== '~') return v;
  if (!/^~([\\/]|$)/.test(v)) return null;
  return res.home ? p.join(res.home, v.slice(1)) : null;
}

// A relative target while the folder is unknown (after a cd the guard cannot follow), or a
// `~` it cannot expand, sets res.lost: decide() then refuses instead of guessing.
// res.lost holds the first reason (a string): decide() puts it in the refusal text.
const lose = (res, why) => { if (!res.lost) res.lost = why; };
function addTarget(wd, base, p, res) {
  if (!wd || wd.dyn || !wd.v) return;
  const lower = wd.v.toLowerCase();
  if (DEVICES.has(lower) || lower.startsWith('/dev/fd/')) return;
  const v = tilde(wd, res, p);
  if (v == null) { lose(res, 'writes to a ~user, ~+ or ~- path it cannot expand'); return; }
  // an unquoted {a,b}, [x] or ? expands to other names (tmp/{x,../src/y}): not followed
  if (!wd.q && /[{[?]/.test(v)) { lose(res, 'has a brace, [ ] or ? in a write target, which can expand to other names'); return; }
  // a `*` in a folder part can walk into a link inside tmp/ (rm tmp/l*/app.js); `tmp/*.log` is fine
  if (!wd.q && /\*[^/]*\//.test(v)) { lose(res, 'has a * in a folder part of a write target, which can reach a link to another folder'); return; }
  if (!p.isAbsolute(v) && base == null) { lose(res, 'writes a relative path after a cd the guard cannot follow'); return; }
  res.targets.add(p.resolve(base == null ? '' : base, v));
}

// Operands and option values (GNU style); withArg: the options that take the next word.
function opsOf(args, withArg = new Set()) {
  const ops = [];
  const vals = {};
  for (let j = 0; j < args.length; j++) {
    const w = args[j];
    const v = w.v;
    if (v === '--') { ops.push(...args.slice(j + 1)); break; }
    if (v.length > 1 && v[0] === '-') {
      const eq = v.indexOf('=');
      if (v.startsWith('--') && eq > 0) vals[v.slice(0, eq)] = { ...w, v: v.slice(eq + 1) };
      else if (withArg.has(v)) { vals[v] = args[j + 1]; j++; }
      else if (!v.startsWith('--')) {
        // a short-option cluster: the first flag that takes a value ends it (-sSLo f, -qO f, -tDIR)
        for (let c = 1; c < v.length; c++) {
          if (!withArg.has(`-${v[c]}`)) continue;
          const rest = v.slice(c + 1);
          if (rest) vals[`-${v[c]}`] = { ...w, v: rest }; else { vals[`-${v[c]}`] = args[j + 1]; j++; }
          break;
        }
      }
      continue;
    }
    ops.push(w);
  }
  return { ops, vals };
}

// sed -i / perl -i: the files edited in place (the first operand is the script unless -e gave it).
function inPlaceTargets(args, perl = false) {
  let inplace = false;
  let hasScript = false;
  const ops = [];
  for (let j = 0; j < args.length; j++) {
    const w = args[j];
    const v = w.v;
    if (v === '--') { ops.push(...args.slice(j + 1)); break; }
    if (v.startsWith('--')) {
      if (v === '--in-place' || v.startsWith('--in-place=')) inplace = true;
      else if (v === '--expression' || v === '--file' || v === '--line-length') { hasScript = hasScript || v !== '--line-length'; j++; }
      else if (v.startsWith('--expression=') || v.startsWith('--file=')) hasScript = true;
      continue;
    }
    if (v.length > 1 && v[0] === '-') {
      for (let c = 1; c < v.length; c++) {
        const ch = v[c];
        if (ch === 'i') { inplace = true; if (c === v.length - 1 && args[j + 1] && args[j + 1].v === '') j++; break; } // BSD: -i ''
        if (perl ? (ch === 'e' || ch === 'E') : (ch === 'e' || ch === 'f' || ch === 'l')) { hasScript = hasScript || ch !== 'l'; if (c === v.length - 1) j++; break; }
      }
      continue;
    }
    ops.push(w);
  }
  if (!inplace) return [];
  return hasScript ? ops : ops.slice(1);
}

// Read-only git subcommands; every other subcommand (and any alias) counts as a write, so a
// command git adds later, or a user alias, is refused rather than missed. The ones in the
// second line are read-only only in the forms gitCheck() checks below.
const GIT_READ = new Set(['status', 'log', 'diff', 'show', 'blame', 'annotate', 'grep', 'rev-parse', 'rev-list', 'ls-files', 'ls-tree', 'ls-remote', 'cat-file', 'describe', 'shortlog', 'whatchanged', 'range-diff', 'cherry', 'merge-base', 'name-rev', 'for-each-ref', 'show-ref', 'show-branch', 'count-objects', 'check-ignore', 'check-attr', 'check-ref-format', 'var', 'version', 'help', 'fetch', 'diff-tree', 'diff-index', 'diff-files', 'verify-commit', 'verify-tag',
  'stash', 'tag', 'branch', 'config', 'remote', 'worktree', 'sparse-checkout', 'submodule', 'reflog', 'format-patch', 'archive', 'apply', 'clean', 'add', 'clone']);
const GIT_GLOBAL_WITH_ARG = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix']);
const BRANCH_WRITE = new Set(['-d', '-D', '-m', '-M', '-c', '-C', '-f', '-u', '--delete', '--move', '--copy', '--force', '--unset-upstream', '--edit-description', '--set-upstream-to']);
const BRANCH_LIST = new Set(['-l', '--list', '-a', '--all', '-r', '--remotes', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--show-current', '-v', '-vv', '--verbose']);
const TAG_LIST = new Set(['-l', '--list', '-v', '--verify', '-n', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at']);
const APPLY_READ = new Set(['--check', '--stat', '--numstat', '--summary']);
// `git -c` settings that change only how output looks (they run nothing).
const GIT_SAFE_C = /^(?:color\.[\w.-]+=[\w-]*|user\.(?:name|email)=[^\n]*|core\.quotepath=\w*|core\.pager=(?:cat|less|more)|pager\.[\w-]+=(?:false|cat)|column\.ui=\w*|advice\.[\w.-]+=\w*|i18n\.[\w.-]+=[\w-]*)$/i;
// Options of read commands that write a file or run a program: they make the command a write.
// git accepts a unique prefix of a long option (--open-f, --upload-p), so match by prefix too.
// GIT_* settings that change only how git looks or prompts (any other GIT_* is refused).
const GIT_SAFE_ENV = /^(?:GIT_PAGER=(?:cat|less)|GIT_TERMINAL_PROMPT=0|GIT_OPTIONAL_LOCKS=0|GIT_CONFIG_NOSYSTEM=1)$/;
const GIT_RUN_OPTS = ['--ext-diff', '--upload-pack', '--receive-pack', '--exec', '--open-files-in-pager'];
const GIT_RUNS = (r) => { const o = r.split('=')[0]; return GIT_RUN_OPTS.some((f) => o.startsWith(f)) || (o.length >= 4 && o.startsWith('--') && GIT_RUN_OPTS.some((f) => f.startsWith(o))); };
// res.git gets the refused subcommand ('-c' for a `git -c` / `--config-env` setting, which can
// run any command through an alias or a hook setting); res.gitAlias is set when a command
// defines an alias (the builders' push rule refuses that); file outputs go through addTarget.
function gitCheck(args, res, base, p) {
  let k = 0;
  let config = false;
  while (k < args.length) {
    const v = args[k].v;
    if (v === '-c' || v === '--config-env' || v.startsWith('--config-env=')) {
      const val = v === '-c' || v === '--config-env' ? (args[k + 1] ? args[k + 1].v : '') : v.slice(13);
      if (/^alias\./i.test(val)) res.gitAlias = true;
      if (v !== '-c' || !GIT_SAFE_C.test(val)) config = true; // --config-env reads a variable: never safe
    }
    if (v === '--exec-path' || v.startsWith('--exec-path=')) config = true; // runs git's helpers from there
    if (GIT_GLOBAL_WITH_ARG.has(v)) { k += 2; continue; }
    if (v.startsWith('-')) { k++; continue; }
    break;
  }
  if (config) res.git.add('-c');
  const sw = args[k];
  if (!sw || sw.dyn) return;
  const sub = sw.v;
  const restW = args.slice(k + 1);
  const rest = restW.map((w) => w.v);
  const operands = rest.filter((r) => !r.startsWith('-'));
  const opt = (r) => r.split('=')[0];
  const out = (names) => restW.forEach((w, i) => {
    const eq = w.v.indexOf('=');
    const name = eq > 0 ? w.v.slice(0, eq) : w.v;
    if (!names.includes(name)) return;
    addTarget(eq > 0 ? { ...w, v: w.v.slice(eq + 1) } : restW[i + 1], base, p, res);
  });
  let write = !GIT_READ.has(sub);
  out(['--output']); // log, show, diff and others write their output file there
  if (rest.some(GIT_RUNS) || (sub === 'grep' && rest.some((r) => r.startsWith('-O')))) { res.git.add(sub); res.gitRun = sub; return; }
  if (['fetch', 'pull', 'clone', 'ls-remote', 'archive'].includes(sub) && rest.includes('-u')) { res.git.add(sub); return; }
  if (sub === 'fetch' && operands.some((r) => r.includes(':') && !/^[a-z+.-]+:\/\//i.test(r) && !/^[\w.-]+@[\w.-]+:/.test(r))) { res.git.add(sub); return; } // a refspec writes local refs
  if (sub === 'stash') write = !(rest[0] === 'list' || rest[0] === 'show');
  else if (sub === 'tag') write = operands.length > 0 && !rest.some((r) => TAG_LIST.has(opt(r)));
  else if (sub === 'branch') write = rest.some((r) => BRANCH_WRITE.has(opt(r))) || (operands.length > 0 && !rest.some((r) => BRANCH_LIST.has(opt(r)) || r.startsWith('--format') || r.startsWith('--sort')));
  else if (sub === 'worktree' || sub === 'sparse-checkout') write = rest[0] !== 'list';
  else if (sub === 'config') {
    write = operands.length >= 2 || rest.some((r) => ['--unset', '--unset-all', '--replace-all', '--add', '--rename-section', '--remove-section', '-e', '--edit', 'set', 'unset'].includes(r));
    if (write && rest.some((r) => /^alias\./i.test(r))) res.gitAlias = true;
  } else if (sub === 'remote') write = rest.length > 0 && !['-v', '--verbose', 'show', 'get-url'].includes(rest[0]);
  else if (sub === 'submodule') write = rest.length > 0 && !['status', 'summary'].includes(rest[0]);
  else if (sub === 'reflog') write = ['expire', 'delete'].includes(rest[0]);
  else if (sub === 'apply') write = !rest.some((r) => APPLY_READ.has(r)) || rest.some((r) => ['--apply', '--index', '--cached', '--3way', '-3'].includes(r));
  else if (sub === 'clean' || sub === 'add') {
    const flags = rest.filter((r) => /^-[a-zA-Z]+$/.test(r)).map((r) => r.slice(1)).join('');
    const dry = rest.includes('--dry-run') || flags.includes('n');
    const force = rest.includes('--force') || flags.includes('f');
    // add: only -n / -v / --dry-run count as a dry run (other flags are refused, to be safe)
    write = !dry || (sub === 'clean' && force) || (sub === 'add' && /[^nv]/.test(flags));
  } else if (sub === 'archive') out(['-o']);
  else if (sub === 'format-patch' && !rest.includes('--stdout')) {
    if (rest.some((r) => /^(-o|--output-directory)(=|$)/.test(r))) out(['-o', '--output-directory']);
    else addTarget({ v: '.', dyn: false, q: false }, base, p, res); // writes 0001-*.patch here
  } else if (sub === 'clone') {
    const ops = restW.filter((w) => !w.v.startsWith('-'));
    if (ops.length >= 2) addTarget(ops[ops.length - 1], base, p, res);
    else if (ops.length === 1 && !ops[0].dyn) addTarget({ ...ops[0], v: ops[0].v.replace(/[\\/]+$/, '').replace(/^.*[\\/:]/, '').replace(/\.git$/, '') || '.' }, base, p, res);
  }
  if (write) res.git.add(sub);
}

const PS_TARGETS = {
  'set-content': 'first', sc: 'first', 'add-content': 'first', ac: 'first', 'clear-content': 'first', clc: 'first',
  'out-file': 'first', 'tee-object': 'first', tee: 'first', 'new-item': 'first', ni: 'first', mkdir: 'first', md: 'first',
  'rename-item': 'first', rni: 'first', ren: 'first',
  'remove-item': 'all', ri: 'all', rm: 'all', del: 'all', erase: 'all', rd: 'all', rmdir: 'all',
  'copy-item': 'dest', cpi: 'dest', cp: 'dest', copy: 'dest',
  'move-item': 'both', mi: 'both', mv: 'both', move: 'both',
  'expand-archive': 'dest', 'compress-archive': 'dest',
};
const CMD_BUILTINS = { del: 'all', erase: 'all', rd: 'all', rmdir: 'all', md: 'all', mkdir: 'all', ren: 'all', rename: 'all', move: 'all', copy: 'dest', xcopy: 'dest' };
const PS_CD = new Set(['cd', 'chdir', 'sl', 'set-location', 'pushd', 'push-location']);
const PS_VALUED = new Set(['value', 'encoding', 'itemtype', 'type', 'name', 'newname', 'filter', 'include', 'exclude', 'credential', 'delimiter', 'stream', 'inputobject', 'width']);
function psArgs(args) {
  const paths = [];
  const dests = [];
  const pos = [];
  const split = (w) => (w ? w.v.split(',').map((v) => ({ ...w, v })) : []);
  for (let j = 0; j < args.length; j++) {
    const w = args[j];
    if (w.v.length > 1 && w.v[0] === '-' && !w.q) {
      let name = w.v.slice(1).toLowerCase();
      let val;
      const colon = name.indexOf(':');
      if (colon > 0) { val = { ...w, v: w.v.slice(colon + 2) }; name = name.slice(0, colon); }
      const isPath = name.length >= 2 && ['path', 'literalpath', 'filepath', 'pspath'].some((f) => f.startsWith(name));
      const isDest = name.length >= 2 && ('destination'.startsWith(name) || 'destinationpath'.startsWith(name));
      if (isPath || isDest || PS_VALUED.has(name)) {
        if (!val) { val = args[j + 1]; j++; }
        if (isPath) paths.push(...split(val));
        if (isDest) dests.push(...split(val));
      }
      continue;
    }
    pos.push(...split(w));
  }
  return { paths, dests, pos };
}

function shellString(args, from) {
  for (let j = from; j < args.length; j++) if (!args[j].v.startsWith('-')) return args[j];
  return undefined;
}

// One simple command: returns the base folder after it (cd), null when unknown.
function segment(words, base, p, mode, depth, res) {
  let k = 0;
  for (;;) {
    const w = words[k];
    if (!w) return base;
    if (mode !== 'ps' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w.v)) { k++; continue; }
    if (!w.q && (w.v === '{' || w.v === '}')) { k++; continue; } // a block, also PowerShell & { }
    const pre = mode === 'ps' ? '' : w.v;
    if (['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', '{', '}', 'time', 'command', 'builtin', 'exec', 'nohup'].includes(pre)) { k++; continue; }
    if (['sudo', 'doas', 'env', 'nice', 'stdbuf', 'timeout', 'xargs', 'npx'].includes(pre)) {
      const withArg = { npx: ['-p', '--package'], sudo: ['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U'], doas: ['-u', '-C'], env: ['-u', '-C'], nice: ['-n'], stdbuf: [], timeout: ['-s', '-k'], xargs: ['-I', '-n', '-P', '-L', '-d', '-s', '-a', '-E'] }[pre];
      k++;
      while (words[k] && (words[k].v.startsWith('-') || (pre === 'env' && words[k].v.includes('=')))) k += withArg.includes(words[k].v) ? 2 : 1;
      if (pre === 'timeout') k++;
      continue;
    }
    break;
  }
  const cw = words[k];
  if (cw.dyn) return base;
  const cmd = cw.v.replace(/^.*[\\/]/, '').toLowerCase().replace(/\.exe$/, '');
  const args = words.slice(k + 1);
  const add = (w) => addTarget(w, base, p, res);
  // Deeper than two levels is not read: refused as lost, not allowed.
  const recurse = (text, m) => { if (!text) return; if (depth < 2) scan(text, base, p, m, depth + 1, res); else lose(res, 'nests commands deeper than two levels'); };
  // null: the folder is unknown from here on (a later relative target sets res.lost).
  const cdTo = (d) => {
    if (!d) return res.home || null; // plain cd: home
    if (d.dyn || d.v === '-') return null;
    const v = tilde(d, res, p);
    if (v == null || (!p.isAbsolute(v) && base == null)) return null;
    const next = p.resolve(base == null ? '' : base, v);
    return next.length > MAX_BASE ? null : next;
  };
  if (cmd === 'git') { gitCheck(args, res, base, p); return base; }
  if (cmd === 'pwsh' || cmd === 'powershell') {
    const j = args.findIndex((a) => { const n = a.v.toLowerCase(); return n === '-c' || (n.length > 2 && '-command'.startsWith(n)); });
    if (j >= 0) recurse(args.slice(j + 1).map((a) => a.v).join(' '), 'ps');
    return base;
  }
  if (['sh', 'bash', 'zsh', 'dash', 'ksh'].includes(cmd)) {
    const j = args.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a.v));
    if (j >= 0) { const str = shellString(args, j + 1); if (str) recurse(str.v, mode === 'ps' ? 'sh' : mode); }
    // No -c and no script file: the script comes from stdin (a heredoc, `<`, a pipe), unread.
    else if (!args.some((a) => !a.v.startsWith('-'))) lose(res, 'runs a shell script fed on stdin');
    return base;
  }
  if (cmd === 'cmd') { // Windows cmd.exe: /c and /k run the rest like sh -c
    const j = args.findIndex((a) => /^\/[ck]$/i.test(a.v));
    if (j >= 0) recurse(args.slice(j + 1).map((a) => a.v).join(' '), 'win');
    return base;
  }
  if (mode === 'ps' && (cmd === 'iex' || cmd === 'invoke-expression')) { recurse(args.map((a) => a.v).join(' '), 'ps'); return base; }
  if (mode === 'ps') {
    if (PS_CD.has(cmd)) { const a = psArgs(args); return cdTo(a.paths[0] || a.pos[0]); }
    if (cmd === 'popd' || cmd === 'pop-location') return null;
    if (['invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm', 'curl', 'wget'].includes(cmd)) {
      const j = args.findIndex((a) => { const nm = a.v.toLowerCase().split(':')[0]; return nm.length > 2 && '-outfile'.startsWith(nm); });
      if (j >= 0) add(args[j].v.includes(':') ? { ...args[j], v: args[j].v.slice(args[j].v.indexOf(':') + 1) } : args[j + 1]);
      if (cmd === 'curl' || cmd === 'wget') { const { vals } = opsOf(args, new Set(['-o', '--output', '-O', '--output-document'])); add(vals[cmd === 'curl' ? '-o' : '-O'] || vals['--output'] || vals['--output-document']); } // PowerShell 7: the real curl and wget
      return base;
    }
    const kind = PS_TARGETS[cmd];
    if (!kind) return base;
    const a = psArgs(args);
    a.paths.forEach(add);
    a.dests.forEach(add);
    if (kind === 'first') add(a.pos[0]);
    else if (kind === 'all') a.pos.forEach(add);
    else if (kind === 'dest') add(a.pos[1]);
    else { add(a.pos[0]); add(a.pos[1]); }
    return base;
  }
  if (mode === 'win' && CMD_BUILTINS[cmd]) { // cmd.exe built-ins (after cmd /c); options start with /
    const ops = args.filter((a) => !a.v.startsWith('/'));
    const kind = CMD_BUILTINS[cmd];
    if (kind === 'all') ops.forEach(add);
    else if (kind === 'dest') add(ops[ops.length - 1]);
    else { ops.forEach(add); }
    return base;
  }
  switch (cmd) {
    case 'cd': case 'pushd': return cdTo(opsOf(args).ops[0]);
    case 'popd': return null;
    case 'eval': recurse(args.map((a) => a.v).join(' '), mode); return base;
    case 'sed': case 'gsed': inPlaceTargets(args).forEach(add); return base;
    case 'perl': inPlaceTargets(args, true).forEach(add); return base;
    case 'tee': opsOf(args).ops.forEach(add); return base;
    case 'cp': case 'install': {
      const { ops, vals } = opsOf(args, new Set(cmd === 'cp' ? ['-t', '-S', '--target-directory'] : ['-t', '-m', '-o', '-g', '-S', '--target-directory']));
      const t = vals['-t'] || vals['--target-directory'];
      if (t) add(t); else if (ops.length >= 2) add(ops[ops.length - 1]);
      return base;
    }
    case 'mv': {
      const { ops, vals } = opsOf(args, new Set(['-t', '-S', '--target-directory']));
      ops.forEach(add);
      add(vals['-t'] || vals['--target-directory']);
      return base;
    }
    case 'rm': case 'rmdir': case 'unlink': case 'shred': case 'touch': case 'mkdir': case 'truncate': {
      const withArg = { touch: ['-d', '-r', '-t'], mkdir: ['-m'], truncate: ['-s', '-r'], shred: ['-n', '-s'] }[cmd] || [];
      opsOf(args, new Set(withArg)).ops.forEach(add);
      return base;
    }
    case 'ln': {
      const { ops, vals } = opsOf(args, new Set(['-t', '-S', '--target-directory']));
      // every operand: a hard link into tmp/ reaches the work, and a link made in the same
      // command does not exist yet when the guard looks
      add(vals['-t'] || vals['--target-directory']);
      ops.forEach(add);
      if (ops.length === 1 && !ops[0].dyn) add({ ...ops[0], v: ops[0].v.replace(/^.*[\\/]/, '') });
      return base;
    }
    case 'chmod': case 'chown': case 'chgrp': {
      const { ops, vals } = opsOf(args);
      (vals['--reference'] ? ops : ops.slice(1)).forEach(add);
      return base;
    }
    case 'curl': { const { vals } = opsOf(args, new Set(['-o', '--output'])); add(vals['-o'] || vals['--output']); return base; }
    case 'wget': { const { vals } = opsOf(args, new Set(['-O', '--output-document'])); add(vals['-O'] || vals['--output-document']); return base; }
    case 'tar': {
      let extract = false;
      let create = false;
      let dir;
      let file;
      for (let j = 0; j < args.length; j++) {
        const w = args[j];
        const v = w.v;
        if (v.startsWith('--')) {
          const [name, val] = v.split(/=(.*)/s);
          if (name === '--extract' || name === '--get') extract = true;
          else if (['--create', '--append', '--update'].includes(name)) create = true;
          else if (name === '--directory' || name === '--file') { const x = val !== undefined ? { ...w, v: val } : args[++j]; if (name === '--file') file = x; else dir = x; }
          continue;
        }
        const cluster = v.startsWith('-') ? v.slice(1) : (j === 0 && /^[A-Za-z]+$/.test(v) ? v : null);
        if (cluster == null) continue;
        for (let c = 0; c < cluster.length; c++) {
          const ch = cluster[c];
          if (ch === 'x') extract = true;
          else if (ch === 'c' || ch === 'r' || ch === 'u') create = true;
          else if (ch === 'f' || ch === 'C') {
            const rest = cluster.slice(c + 1);
            const x = rest ? { ...w, v: rest } : args[++j];
            if (ch === 'f') file = x; else dir = x;
            break;
          }
        }
      }
      if (extract) add(dir || { v: '.', dyn: false, q: false });
      if (create && file && file.v !== '-') add(file);
      return base;
    }
    case 'unzip': {
      if (args.some((a) => ['-l', '-t', '-v', '-Z', '-p'].includes(a.v))) return base;
      const { vals } = opsOf(args, new Set(['-d', '-x']));
      add(vals['-d'] || { v: '.', dyn: false, q: false });
      return base;
    }
    case 'patch': {
      if (args.some((a) => a.v === '--dry-run')) return base;
      const { ops, vals } = opsOf(args, new Set(['-d', '--directory', '-i', '--input', '-p', '-o', '--output', '-r', '-B', '-z', '-F', '-V', '-D']));
      add(vals['-o'] || vals['--output'] || ops[0] || vals['-d'] || vals['--directory'] || { v: '.', dyn: false, q: false });
      return base;
    }
    case 'prettier': case 'eslint': case 'biome': case 'stylelint': {
      const flags = cmd === 'eslint' || cmd === 'stylelint' ? ['--fix'] : ['--write', '-w', '--apply', '--fix'];
      if (!args.some((a) => flags.includes(a.v.split('=')[0]))) return base;
      const ops = opsOf(args, new Set(['--config', '-c', '--ignore-path', '--plugin', '--parser', '--rule', '--ext', '--format', '-f', '--output-file', '-o'])).ops
        .filter((a) => !(cmd === 'biome' && ['format', 'check', 'lint', 'ci'].includes(a.v)));
      (ops.length ? ops : [{ v: '.', dyn: false, q: false }]).forEach(add);
      return base;
    }
    case 'npm': case 'pnpm': case 'yarn': {
      const ops = opsOf(args).ops.map((a) => a.v);
      if ((ops[0] === 'version' && ops.length > 1) || (ops[0] === 'pkg' && ['set', 'delete', 'fix'].includes(ops[1]))) add({ v: 'package.json', dyn: false, q: false });
      return base;
    }
    case 'dd': args.filter((a) => a.v.startsWith('of=')).forEach((a) => add({ ...a, v: a.v.slice(3) })); return base;
    case 'find': {
      if (!args.some((a) => a.v === '-delete')) return base;
      const roots = [];
      for (const a of args) { if (a.v.startsWith('-') || a.v === '(' || a.v === '!') break; roots.push(a); }
      (roots.length ? roots : [{ v: '.', dyn: false, q: false }]).forEach(add);
      return base;
    }
    default: return base;
  }
}

function scan(command, base0, p, mode, depth, res) {
  const subs = [];
  const toks = lexShell(command, mode, subs);
  const stack = [];
  let base = base0;
  let words = [];
  let test = false; // inside [[ ... ]], where > and < compare strings
  // A cd counts as done only when `&&` follows it; after `;`, `||` it may have failed, so the
  // folder becomes unknown. A cd in a pipeline (`a | cd x`) runs in its own process and moves
  // nothing; a list sent to the background with `&` does not move the folder after it.
  // CDPATH changes where cd goes, so a command that sets it is not followed.
  let listBase = base;
  let prevOp;
  const end = (op) => {
    if (words.length) {
      const before = base;
      // CDPATH changes where cd goes; a GIT_* setting can point git at another repo or make it
      // run a program (GIT_EXTERNAL_DIFF, GIT_PAGER, GIT_CONFIG_*): neither is followed.
      if (words.some((w) => w.v.startsWith('CDPATH='))) lose(res, 'sets CDPATH, which changes where cd goes');
      if (words.some((w) => /^GIT_[A-Za-z0-9_]*=/.test(w.v) && !GIT_SAFE_ENV.test(w.v))) lose(res, 'sets a GIT_* variable that can point git elsewhere or run a program');
      const after = segment(words, base, p, mode, depth, res);
      if (prevOp === '|' || op === '|') base = before;
      else if (after !== before && op !== '&&') base = null;
      else base = after;
    }
    if (op === '&') base = listBase;
    if (op === ';' || op === '\n' || op === '&') listBase = base;
    prevOp = op;
    words = [];
  };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (!t.op) {
      if (!t.q && t.v === '[[' && !words.length) test = true;
      else if (!t.q && t.v === ']]') test = false;
      words.push(t);
      continue;
    }
    if (test && (t.op === '>' || t.op === '<')) continue;
    if (REDIR_OUT.has(t.op) || t.op === '<' || t.op === '<&' || t.op === '<<<') {
      const nx = toks[k + 1];
      if (!nx || nx.op) continue; // >(...) process substitution, or nothing
      k++;
      if (!REDIR_OUT.has(t.op)) continue; // input
      if (t.op === '>&' && !nx.q && (nx.v === '-' || /^\d+$/.test(nx.v))) continue; // 2>&1
      addTarget(nx, base, p, res);
      continue;
    }
    if (t.op === '(') { end(); stack.push(base); listBase = base; prevOp = undefined; continue; }
    if (t.op === ')') { end(); if (stack.length) base = stack.pop(); listBase = base; prevOp = undefined; continue; }
    end(t.op);
  }
  end();
  if (subs.lost) lose(res, 'has an unclosed $( or backtick');
  if (depth < 2) for (const sub of subs) scan(sub, base0, p, mode, depth + 1, res);
  else if (subs.length) lose(res, 'nests $(...) deeper than two levels');
}

// { targets: [absolute paths written], git: [repo-changing git subcommands], lost }
// lost: the guard could not follow the command (decide() refuses it).
export function qaShellWrites(command, { base, path: p, mode = 'sh', home }) {
  const res = { targets: new Set(), git: new Set(), lost: false, home: typeof home === 'string' && home ? home : undefined };
  if (typeof command === 'string' && command) scan(command, base, p, mode, 0, res);
  return { targets: [...res.targets], git: [...res.git], lost: Boolean(res.lost), gitRun: res.gitRun || '', lostWhy: typeof res.lost === 'string' ? res.lost : '', gitAlias: Boolean(res.gitAlias) };
}

// Where QA may write, as the refusal says it: the real OS temp folder (on macOS that is
// $TMPDIR under /var/folders, not /tmp) and the project folders.
function qaWhere(env) {
  const tmp = (Array.isArray(env.tmpdirs) && env.tmpdirs[0]) || env.tmpdir;
  return `the OS temp folder (${tmp}) or ${QA_WRITE_DIRS.join(', ')} (use .agentic-team/tmp/ for scratch files)`;
}

// The folders QA may write to, resolved once; the returned test resolves each target once
// (the same check as inside(), without resolving every folder again for every target).
function qaWriteCheck(env) {
  const project = env.projectDir;
  const sep = env.path.sep;
  const under = (k, r) => k === r || k.startsWith(r.endsWith(sep) ? r : r + sep);
  const realProject = pathKey(realish(project, env), env);
  // A project folder (tmp/, dist/, ...) counts only if it is a real folder at its own place:
  // its real path must be the real project path plus its name. A dist/ that links elsewhere,
  // or a build/ that links to src/ or out/ to .git (git stores links), is not allowed.
  const projectRoots = QA_WRITE_DIRS.map((d) => {
    const real = pathKey(realish(env.path.join(project, ...d.split('/')), env), env);
    const own = pathKey(env.path.join(realish(project, env), ...d.split('/')), env);
    return real === own ? real : null;
  }).filter((k) => k && under(k, realProject));
  const roots = [...(Array.isArray(env.tmpdirs) ? env.tmpdirs : []), env.tmpdir].filter(Boolean).map((d) => pathKey(realish(d, env), env)).concat(projectRoots);
  return (target) => {
    if (target.length > MAX_PATH) return false;
    const k = pathKey(realish(target, env), env);
    return roots.some((r) => under(k, r));
  };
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
      return qaWriteCheck(env)(target) ? { allow: true } : { allow: false, reason: `qa-engineer never edits the work, so the review stays independent; it may write only to ${qaWhere(env)}; refused: ${target}` };
    }
    return { allow: true };
  }
  // Bash and PowerShell
  if (role === 'qa-engineer') {
    const cwd = typeof input.cwd === 'string' && env.path.isAbsolute(input.cwd) ? input.cwd : project;
    const mode = tool === 'PowerShell' ? 'ps' : env.platform === 'win32' ? 'win' : 'sh';
    const r = qaShellWrites(typeof ti.command === 'string' ? ti.command : '', { base: cwd, path: env.path, mode, home: env.home });
    const mayWrite = r.targets.length ? qaWriteCheck(env) : null;
    const bad = r.targets.find((t) => !mayWrite(t));
    const where = qaWhere(env);
    if (!bad && r.lost) return { allow: false, reason: `qa-engineer never edits the work, so the review stays independent; this ${tool} command ${r.lostWhy || 'writes or runs something the guard cannot follow'}, so the guard cannot follow it; use plain paths into ${where}; refused` };
    if (bad) return { allow: false, reason: `qa-engineer never edits the work, so the review stays independent; this ${tool} command writes outside ${where}; refused: ${bad}` };
    if (r.git.includes('-c')) return { allow: false, reason: 'qa-engineer never edits the work, so the review stays independent; `git -c` (other than colour, pager=cat and user settings), `--config-env` and `--exec-path` can run any command through an alias or a hook setting; run git without it; refused' };
    if (r.git.length && r.gitRun === r.git[0]) return { allow: false, reason: `qa-engineer never edits the work, so the review stays independent; \`git ${r.gitRun}\` is given an option that runs a program or writes a file (--ext-diff, --upload-pack, --receive-pack, --exec, --open-files-in-pager, grep -O, -u), even when abbreviated; refused` };
    if (r.git.length) return { allow: false, reason: `qa-engineer never edits the work, so the review stays independent; \`git ${r.git[0]}\` is not on the guard's list of read-only git commands (it can change the files, index, history, refs, remote or config of the repo); refused` };
  }
  if (BUILDERS.has(role)) {
    const cmd = typeof ti.command === 'string' ? ti.command : '';
    let hit = BUILDER_DENY.find(([re]) => re.test(cmd));
    // The push regex looks at most 32 options ahead (to stay fast); the linear parser has no
    // bound. It can only add a block, never lift one the regex made.
    if (!hit && /\bgit\b/i.test(cmd)) {
      const g = qaShellWrites(cmd, { base: project, path: env.path, mode: tool === 'PowerShell' ? 'ps' : env.platform === 'win32' ? 'win' : 'sh' });
      if (g.git.includes('push')) hit = [null, 'git push'];
      // An alias can rename push (git -c alias.p=push p), so defining one needs the human too.
      else if (g.gitAlias) hit = [null, 'a git alias (git -c alias.* or git config alias.*), which could rename git push'];
    }
    if (hit) return { allow: false, reason: `${role} may not run ${hit[1]}, because it needs the human's yes; ask the human to do it (approvals.md)` };
  }
  return { allow: true };
}

export function realEnvFor(input, environ = process.env) {
  const projectDir = path.resolve(environ.CLAUDE_PROJECT_DIR || (input && input.cwd) || process.cwd());
  const envFs = { fs, path, platform: process.platform };
  return {
    path, fs, platform: process.platform, projectDir, tmpdir: os.tmpdir(), home: (() => { try { return os.homedir(); } catch { return undefined; } })(),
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
