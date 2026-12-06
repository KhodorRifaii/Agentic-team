#!/usr/bin/env node
// Installs Agentic-team agents into a project (or your global Claude Code folder).
// Node 22 or later, no dependencies (only the third-party skills step needs Node 22.20,
// the skills CLI's own requirement). Never overwrites lessons, board.md or decisions.md.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { CMD_RE, parseSkillsTsv } from './scripts/lib/commands.mjs';
import { guard, checkTarget, badWin32Name, samePath, isLink, Refusal } from './scripts/lib/paths.mjs';
import { findNpxCli, onPath, runSkillCommand } from './scripts/lib/npx.mjs';
import { createExclusive, rewriteInPlace } from './scripts/lib/fsx.mjs';
import { plan as planBlock, decodeStrict, Stop } from './scripts/claude-md-block.mjs';
import { parseAgent, FrontmatterError } from './scripts/lib/frontmatter.mjs';
import { generate as generateFor, ADAPTERS, AdapterError } from './scripts/lib/adapters.mjs';
import { buildCharter, hasManualImport, importBlock, CHARTER_MARKERS, IMPORT_MARKERS } from './scripts/lib/charter.mjs';
import { checkMemoryDir, parseMemoryJson, memoryJson, frontmatter, findNameClash, MEMORY_FILE } from './scripts/lib/memory.mjs';
import { mergeGuardHook, mergeCodexHook, codexHookCommand } from './scripts/lib/settings.mjs';
import { isMain } from './scripts/lib/main.mjs';

const USAGE = `Usage: node install.mjs <role> [options]
       node install.mjs --all [options]

Roles: ROLES

Options:
  --all           install every role, plus the /assemble and /new-agent skills
  --target DIR    project to install into (default: .)
  --global        put agent files and skills in your user Claude folder
                  (CLAUDE_CONFIG_DIR if set to an absolute path, otherwise
                  ~/.claude) instead of DIR/.claude (team state in
                  DIR/.agentic-team is still created)
  --dry-run       print what would happen, change nothing
  --no-skills     copy files only; do not list or install third-party skills
  --force         overwrite agent, shared and skill files that differ
                  (lessons, board.md and decisions.md are never overwritten)
  --yes           do not ask before installing third-party skills
  --state-only    only the team files in DIR/.agentic-team (and drafts/): no
                  .claude/ files and no skills step; for the plugin route
  --no-hooks      do not add the guardrail hook to DIR/.claude/settings.json
                  (nor, with --tools codex, to DIR/.codex/hooks.json)
  --no-agents-md  do not write the team charter block into DIR/AGENTS.md or
                  the AGENTS.md import into an existing CLAUDE.md
  --tools LIST    also generate agent files for other coding tools, as a
                  comma list of: TOOLS
                  (generated; outside Claude Code only one role-identity run
                  in Antigravity; project installs only)
  --memory DIR    optional memory mode: keep board.md, decisions.md,
                  lessons/, briefs/ and plans/ in DIR (for example a folder
                  inside an Obsidian vault) instead of DIR/.agentic-team;
                  writes .agentic-team/memory.json. Only the last folder of
                  DIR is created. Existing state files are kept, never
                  overwritten, and old .agentic-team/ state is not moved
  --help          show this help

Installed layout (in the target project):
  .claude/agents/<role>.md
  .claude/skills/<skill>/SKILL.md          (with --all, for assemble and new-agent)
  .agentic-team/shared/*
  .agentic-team/lessons/<role>.md
  .agentic-team/board.md, decisions.md
  .agentic-team/briefs/, plans/, tmp/, prompts/ (prompts/ only with prompt-engineer)
  .agentic-team/bin/<role> and <role>.cmd  (launchers for sh and Windows)
  .agentic-team/bin/board-append.mjs       (safe one-line board and lesson append)
  .agentic-team/bin/hooks/guard.mjs, bin/lib/  (the guardrail hook and its helpers)
  .claude/settings.json                    (one PreToolUse hook entry merged in; other
                                            settings and hooks are kept; not with
                                            --global, --state-only or --no-hooks)
  .codex/agents/<role>.toml                (only with --tools codex)
  .agentic-team/bin/hooks/codex-hook.mjs,  (only with --tools codex, not with --no-hooks:
  .codex/hooks.json                         the guardrail for Codex, one entry merged in)
  .agents/agents/<role>.md                 (only with --tools antigravity)
  AGENTS.md, CLAUDE.md                     (a marked team charter block in AGENTS.md and
                                            a marked @AGENTS.md import in CLAUDE.md, only
                                            if CLAUDE.md, .claude/CLAUDE.md or
                                            CLAUDE.local.md already exists; the
                                            rest of each file is kept byte for byte; not
                                            with --global, --state-only or --no-agents-md)
  drafts/                                  (only when marketing-specialist is installed)
  With --memory DIR: board.md, decisions.md, lessons/, briefs/ and plans/
  are in DIR instead, with YAML properties for Obsidian, and
  .agentic-team/memory.json records DIR.

Skill commands run inside the target directory, without a shell. A row with -g
installs globally for your user, and the installer says so before it runs. The
skills CLI declares Node 22.20 or later; on an older Node the files are still
copied, the skill step is skipped with a warning, and the exit code is 1.

Safety: the installer refuses to write through a symlink (even with --force),
refuses a symlinked target, and refuses if a needed folder path is an existing
file. It changes nothing then. A real-path check is meant to catch Windows
junctions too; that is tested only with a simulated junction.

Exit codes: 0 ok; 1 refused, or any skill install failed, or npx is missing
under --yes; 2 usage error. Without --yes a missing npx prints the commands
and exits 0.

Third-party skills are other people's code. Read a skill before you install it.`;

const ROLE_RE = /^[a-z][a-z0-9-]{1,30}$/;
const SKILLS = ['assemble', 'new-agent'];

// agentName is the role, or agentic-team:<role> for the plugin route.
export function launcherSh(agentName) {
  return `#!/bin/sh\ncd "$(dirname "$0")/../.."\nexec claude --agent ${agentName} "$@"\n`;
}
export function launcherCmd(agentName) {
  return ['@echo off', 'pushd "%~dp0..\\.." || exit /b 1', `call claude --agent ${agentName} %*`, 'set "rc=%ERRORLEVEL%"', 'popd', 'exit /b %rc%', ''].join('\r\n');
}
export const PLUGIN_NAME = 'agentic-team';

class Exit extends Error {
  constructor(code) { super(`exit ${code}`); this.code = code; }
}

export async function main(argv, io) {
  const { out, err, env, platform, homedir, spawn, execPath, stdin } = io;
  const pathEnv = { fs, path, platform };
  const SRC = io.src;
  const die = (msg) => { err(`error: ${msg}`); throw new Exit(1); };
  const allRoles = fs.readdirSync(path.join(SRC, 'agents'), { withFileTypes: true })
    .filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const usage = () => USAGE.replace('ROLES', allRoles.join(', ')).replace('TOOLS', Object.keys(ADAPTERS).join(', '));

  let roles = [];
  const o = { all: false, target: '.', global: false, dry: false, noSkills: false, force: false, yes: false, stateOnly: false, memory: null, noHooks: false, noAgentsMd: false, tools: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') o.all = true;
    else if (a === '--target') { if (i + 1 >= argv.length) die('--target needs a directory'); o.target = argv[++i]; }
    else if (a === '--global') o.global = true;
    else if (a === '--dry-run') o.dry = true;
    else if (a === '--no-skills') o.noSkills = true;
    else if (a === '--force') o.force = true;
    else if (a === '--yes') o.yes = true;
    else if (a === '--state-only') o.stateOnly = true;
    else if (a === '--no-hooks') o.noHooks = true;
    else if (a === '--no-agents-md') o.noAgentsMd = true;
    else if (a === '--tools') {
      if (i + 1 >= argv.length) die(`--tools needs a list (${Object.keys(ADAPTERS).join(', ')})`);
      for (const t of argv[++i].split(',').map((x) => x.trim())) {
        if (!Object.hasOwn(ADAPTERS, t)) die(`unknown tool in --tools: '${t}' (known: ${Object.keys(ADAPTERS).join(', ')})`);
        if (o.tools.includes(t)) die(`tool named twice in --tools: ${t}`);
        o.tools.push(t);
      }
    }
    else if (a === '--memory') { if (i + 1 >= argv.length) die('--memory needs a folder'); o.memory = argv[++i]; }
    else if (a === '--help' || a === '-h') { out(usage()); return 0; }
    else if (a.startsWith('-')) die(`unknown option: ${a} (see --help)`);
    else roles.push(a);
  }
  if (o.all && roles.length) die(`unexpected argument with --all: ${roles[0]} (to install into a folder, use --target ${roles[0]})`);
  if (o.all) roles = allRoles;
  if (!roles.length) { err(usage()); return 2; }
  for (const r of roles) {
    if (!ROLE_RE.test(r) || badWin32Name(r)) die(`bad role name: ${r}`);
    if (!fs.existsSync(path.join(SRC, 'agents', r, 'agent.md'))) {
      const near = closest(r, allRoles);
      die(`unknown role: ${r} (no agents/${r}/agent.md)${near ? `. Did you mean ${near}?` : ''}`);
    }
  }

  let TARGET = path.resolve(o.target);
  // The plugin route: the plugin folder is a cache that changes on update, so team
  // state is never written inside it (or inside this repo).
  const insideSrc = (t) => [SRC, fs.realpathSync(SRC)].some((root) => { const r = path.relative(root, t); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); });
  if (o.tools.length && (o.global || o.stateOnly)) die('--tools works only for a project install (not with --global or --state-only); nothing was changed');
  if (o.stateOnly) {
    if (o.global) die('--state-only and --global do not go together (state-only writes no .claude/ files)');
    if (insideSrc(TARGET)) die(`refusing to write team files inside the plugin or repo folder: ${TARGET} (nothing was changed)`);
    o.noSkills = true;
  }
  // Neither route installs into the file system root or the home folder itself.
  if (path.parse(TARGET).root === TARGET || (homedir && samePath(TARGET, homedir, pathEnv))) die(`refusing the file system root or the home folder as a project: ${TARGET} (pick the project folder; nothing was changed)`);
  try {
    checkTarget(TARGET, pathEnv);
    if (!o.dry) fs.mkdirSync(TARGET, { recursive: true });
  } catch (e) {
    if (e instanceof Refusal) die(e.message);
    die(`cannot create ${TARGET}`);
  }
  if (fs.existsSync(TARGET) && fs.statSync(TARGET).isDirectory()) TARGET = fs.realpathSync(TARGET);
  if (o.stateOnly && insideSrc(TARGET)) die(`refusing to write team files inside the plugin or repo folder: ${TARGET} (nothing was changed)`);
  if (o.global && env.CLAUDE_CONFIG_DIR && !path.isAbsolute(env.CLAUDE_CONFIG_DIR)) {
    die(`CLAUDE_CONFIG_DIR must be an absolute path, got '${env.CLAUDE_CONFIG_DIR}' (nothing was changed)`);
  }
  const configDir = env.CLAUDE_CONFIG_DIR ? path.resolve(env.CLAUDE_CONFIG_DIR) : null;
  const CLAUDE_DIR = o.global ? (configDir || path.join(homedir, '.claude')) : path.join(TARGET, '.claude');
  const TEAM_DIR = path.join(TARGET, '.agentic-team');
  const stops = o.global ? [TARGET, path.dirname(CLAUDE_DIR)] : [TARGET];

  // ---- optional memory mode: where board, decisions, lessons, briefs and plans live ----
  const MEM_JSON = path.join(TEAM_DIR, MEMORY_FILE);
  let existingMem = null;
  try {
    const mst = fs.lstatSync(MEM_JSON);
    if (!mst.isFile()) die(`${MEM_JSON} is not a regular file (a folder or a link); remove it or fix it (nothing was changed)`);
    existingMem = parseMemoryJson(fs.readFileSync(MEM_JSON, 'utf8'), MEM_JSON);
  } catch (e) {
    if (e instanceof Exit) throw e;
    if (e instanceof Refusal) die(`${e.message} (nothing was changed)`);
    if (!e || e.code !== 'ENOENT') throw e;
  }
  const memCtx = { project: TARGET, teamDir: TEAM_DIR, srcDirs: [SRC, fs.realpathSync(SRC)], homedir };
  let MEM = null;
  try {
    if (o.memory !== null) {
      MEM = checkMemoryDir(o.memory, memCtx, pathEnv);
      const clash = findNameClash(MEM);
      if (clash) out(`warning: another team memory folder named "${path.basename(MEM)}" exists in this vault: ${clash} and ${MEM}. Links like [[${path.basename(MEM)}/briefs/T1]] will be ambiguous; use a different folder name per project.`);
      if (existingMem && !samePath(existingMem, MEM, pathEnv) && !o.force) {
        die(`${MEM_JSON} already points to ${existingMem}; re-run with that --memory folder, or with --force to switch (old state files are not moved; nothing was changed)`);
      }
    } else if (existingMem) {
      if (!path.isAbsolute(existingMem)) die(`memoryDir in ${MEM_JSON} must be an absolute path: ${existingMem} (nothing was changed)`);
      MEM = checkMemoryDir(existingMem, memCtx, pathEnv);
      if (!fs.existsSync(MEM)) die(`the memory folder in ${MEM_JSON} does not exist: ${MEM} (restore it, or re-run with --memory; nothing was changed)`);
    }
  } catch (e) {
    if (e instanceof Refusal) die(`${e.message} (nothing was changed)`);
    throw e;
  }
  const STATE_DIR = MEM || TEAM_DIR;
  const stateStops = MEM ? [MEM] : stops;
  const today = io.today || new Date().toISOString().slice(0, 10);

  // ---- validate every third-party command before doing anything ----------
  const allCmds = [];
  if (!o.noSkills) {
    for (const r of roles) {
      const tsv = path.join(SRC, 'agents', r, 'skills.tsv');
      if (!fs.existsSync(tsv)) continue;
      const { rows, errors } = parseSkillsTsv(fs.readFileSync(tsv, 'utf8'), tsv);
      if (errors.length) die(errors[0]);
      for (const { line, cols } of rows) {
        if (!CMD_RE.test(cols[3])) die(`refusing install command in ${tsv} line ${line}: '${cols[3]}' does not match the allowed pattern`);
        allCmds.push(cols[3]);
      }
    }
  }
  // Several roles can link the same skill: run each command once.
  const cmds = [...new Set(allCmds)];

  // ---- file operations (two passes: check conflicts, then apply) ----------
  let mode = 'check';
  let made = 0; // files and folders really created or overwritten in this run
  const conflicts = [];
  const say = (s) => { if (mode === 'apply') out(s); };
  const g = (dst, st = stops) => {
    try {
      guard(dst, st, pathEnv, (dir) => (o.global && dir === CLAUDE_DIR
        ? '       --force will not help. Point --target at the real folder, or install per project without --global.'
        : null));
    } catch (e) {
      if (e instanceof Refusal) die(e.message);
      throw e;
    }
  };
  const cwd = io.cwd || process.cwd();
  // Paths in output lines are short: relative to the current folder when inside it,
  // ~/... when inside the home folder, otherwise the absolute path.
  const inside = (base, p) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)) ? r : null; };
  const show = (p) => {
    const rel = inside(cwd, p);
    if (rel !== null) return rel === '' ? '.' : rel;
    const h = homedir ? inside(homedir, p) : null;
    return h !== null ? (h === '' ? '~' : `~${path.sep}${h}`) : p;
  };
  const isDir = (p) => { try { return fs.lstatSync(p).isDirectory(); } catch { return false; } };
  const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };

  const putFile = (src, dst) => {
    g(dst);
    if (isDir(dst)) die(`is a folder, not a file: ${dst}`);
    if (exists(dst)) {
      if (fs.readFileSync(src).equals(fs.readFileSync(dst))) { say(`unchanged  ${show(dst)}`); return; }
      if (!o.force) { if (mode === 'check') conflicts.push(dst); return; }
      if (mode === 'apply') {
        // unlink, then create with O_EXCL: a link swapped in after the check is refused, not followed
        if (o.dry) out(`would overwrite ${show(dst)}`); else { fs.unlinkSync(dst); createExclusive(dst, { src }); made++; out(`overwrote  ${show(dst)}`); }
      }
      return;
    }
    if (mode === 'apply') {
      if (o.dry) out(`would copy ${show(dst)}`);
      else { fs.mkdirSync(path.dirname(dst), { recursive: true }); createExclusive(dst, { src }); made++; out(`copied     ${show(dst)}`); }
    }
  };
  // A generated file (agent files for other tools): same rules as putFile.
  const putData = (data, dst) => {
    g(dst);
    if (isDir(dst)) die(`is a folder, not a file: ${dst}`);
    if (exists(dst)) {
      if (fs.readFileSync(dst, 'utf8') === data) { say(`unchanged  ${show(dst)}`); return; }
      if (!o.force) { if (mode === 'check') conflicts.push(dst); return; }
      if (mode === 'apply') {
        if (o.dry) out(`would overwrite ${show(dst)}`); else { fs.unlinkSync(dst); createExclusive(dst, { data }); made++; out(`overwrote  ${show(dst)}`); }
      }
      return;
    }
    if (mode === 'apply') {
      if (o.dry) out(`would generate ${show(dst)}`);
      else { fs.mkdirSync(path.dirname(dst), { recursive: true }); createExclusive(dst, { data }); made++; out(`generated  ${show(dst)}`); }
    }
  };
  const seedFile = (src, dst, role, props) => {
    g(dst, props ? stateStops : stops);
    if (isDir(dst)) die(`is a folder, not a file: ${dst}`);
    if (exists(dst)) { say(`kept      ${show(dst)}`); return; }
    if (mode !== 'apply') return;
    if (o.dry) { out(`would create ${show(dst)}`); return; }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const text = fs.readFileSync(src, 'utf8');
    const body = role ? text.split('ROLE-NAME').join(role) : text;
    // Memory mode only: YAML properties written once at creation, never rewritten.
    createExclusive(dst, { data: props && MEM ? frontmatter(props) + body : body });
    made++;
    out(`created    ${show(dst)}`);
  };
  const makeDir = (dir, st = stops) => {
    g(dir, st);
    if (exists(dir) && !isDir(dir)) die(`not a folder: ${dir} (nothing was changed)`);
    if (mode !== 'apply' || isDir(dir)) return;
    if (o.dry) out(`would create dir ${show(dir)}`); else { fs.mkdirSync(dir, { recursive: true }); made++; out(`created    ${show(dir)}/`); }
  };
  const writeLauncher = (dst, want, executable) => {
    g(dst);
    if (isDir(dst)) die(`is a folder, not a file: ${dst}`);
    if (exists(dst)) {
      if (fs.readFileSync(dst, 'utf8').replace(/[\r\n]+$/, '') === want.replace(/[\r\n]+$/, '')) { say(`unchanged  ${show(dst)}`); return; }
      if (!o.force) { if (mode === 'check') conflicts.push(dst); return; }
    }
    if (mode !== 'apply') return;
    if (o.dry) { out(`would write launcher ${show(dst)}`); return; }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    // unlink, then create with O_EXCL: a link swapped in after the check is refused, not followed
    if (exists(dst)) fs.unlinkSync(dst);
    createExclusive(dst, { data: want });
    if (executable && platform !== 'win32') fs.chmodSync(dst, 0o755);
    made++;
    out(`launcher   ${show(dst)}`);
  };

  // memory.json: written after all checks pass; replaced only with --force (checked above).
  const writeMemoryJson = () => {
    const want = memoryJson(MEM);
    g(MEM_JSON);
    if (isDir(MEM_JSON)) die(`is a folder, not a file: ${MEM_JSON}`);
    if (exists(MEM_JSON) && fs.readFileSync(MEM_JSON, 'utf8') === want) { say(`unchanged  ${show(MEM_JSON)}`); return; }
    if (mode !== 'apply') return;
    if (o.dry) { out(`would write ${show(MEM_JSON)} (memory folder ${MEM})`); return; }
    fs.mkdirSync(path.dirname(MEM_JSON), { recursive: true });
    if (exists(MEM_JSON)) fs.unlinkSync(MEM_JSON);
    createExclusive(MEM_JSON, { data: want });
    made++;
    out(`memory     ${show(MEM_JSON)} -> ${MEM}`);
  };

  // The guardrail hook in the project's .claude/settings.json: merged, never overwritten;
  // a second run adds nothing; written to a temp file and renamed (no half-written file).
  const mergeSettings = () => {
    const dst = path.join(TARGET, '.claude', 'settings.json');
    g(dst);
    if (isDir(dst)) die(`is a folder, not a file: ${dst}`);
    let current = null;
    if (exists(dst)) current = fs.readFileSync(dst, 'utf8');
    let res;
    try { res = mergeGuardHook(current); } catch (e) { die(`${e.message} (nothing was changed)`); }
    if (!res.changed) { say(`unchanged  ${show(dst)} (guardrail hook already there)`); return; }
    if (mode !== 'apply') return;
    if (o.dry) { out(`would merge the guardrail hook into ${show(dst)}`); return; }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const tmp = `${dst}.tmp-${process.pid}`;
    createExclusive(tmp, { data: res.text });
    fs.renameSync(tmp, dst);
    made++;
    out(`hook       ${show(dst)} (guardrail merged)`);
  };

  // The Codex shim (with --tools codex): copied next to guard.mjs, and one entry merged into
  // the project's .codex/hooks.json the same way as .claude/settings.json above.
  const codexHook = () => {
    const shim = path.join(TEAM_DIR, 'bin', 'hooks', 'codex-hook.mjs');
    const dst = path.join(TARGET, '.codex', 'hooks.json');
    const command = codexHookCommand(shim);
    if (!command) { say(`skipped    ${show(dst)} (the project path has a character a hook command cannot quote: " % $ \` ! a line break, or off Windows a backslash)`); return; }
    putFile(path.join(SRC, 'scripts', 'hooks', 'codex-hook.mjs'), shim);
    g(dst);
    if (isDir(dst)) die(`is a folder, not a file: ${dst}`);
    const current = exists(dst) ? fs.readFileSync(dst, 'utf8') : null;
    let res;
    try { res = mergeCodexHook(current, command); } catch (e) { die(`${e.message} (nothing was changed)`); }
    if (!res.changed) { say(`unchanged  ${show(dst)} (Codex guardrail hook already there)`); return; }
    if (mode !== 'apply') return;
    if (o.dry) { out(`would merge the Codex guardrail hook into ${show(dst)}`); return; }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const tmp = `${dst}.tmp-${process.pid}`;
    createExclusive(tmp, { data: res.text });
    fs.renameSync(tmp, dst);
    made++;
    out(`hook       ${show(dst)} (guardrail merged; Codex asks you to review and trust it; it enforces only if Codex sends the agent's name, UNVERIFIED)`);
  };

  // A marked block in a project file (the AGENTS.md charter, the CLAUDE.md import): the rest
  // of the file is kept byte for byte; bad markers, a link, a non-file or non-UTF-8 text stop
  // the install in the check pass, so nothing is changed.
  const HINT = 'fix it or re-run with --no-agents-md (nothing was changed)';
  const writeBlock = (dst, block, markers, label, importPath) => {
    try { guard(dst, stops, pathEnv); } catch (e) { if (e instanceof Refusal) die(`${e.message}; ${HINT}`); throw e; }
    let st = null;
    try { st = fs.lstatSync(dst); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (st && !st.isFile()) die(`${dst} exists but is not a regular file; ${HINT}`);
    // Checked in the check pass, so a read-only file cannot stop the install half way.
    try { fs.accessSync(st ? dst : path.dirname(dst), fs.constants.W_OK); } catch (e) {
      if (e.code === 'ENOENT' && !st) { /* the folder is created later in this run */ } else die(`${show(dst)} cannot be written (${e.code}); ${HINT}`);
    }
    let current = null;
    let p;
    try {
      if (st) current = decodeStrict(fs.readFileSync(dst), dst);
      p = planBlock(current, block, markers);
    } catch (e) {
      if (e instanceof Stop) die(`${e.message} (${show(dst)}); ${HINT}`);
      throw e;
    }
    if (markers === IMPORT_MARKERS && current !== null && !current.includes(markers.start) && hasManualImport(current, importPath)) {
      say(`kept       ${show(dst)} (it already imports AGENTS.md)`);
      return;
    }
    if (current !== null && p.text === current) { say(`unchanged  ${show(dst)} (${label})`); return; }
    if (mode !== 'apply') return;
    if (o.dry) { out(`would ${current === null ? 'create' : 'update'} ${show(dst)} (${label})`); return; }
    if (current === null) createExclusive(dst, { data: p.text });
    else rewriteInPlace(dst, p.text);
    made++;
    out(`${current === null ? 'created   ' : 'updated   '} ${show(dst)} (${label})`);
  };
  // A link is never written through. Two shared-file setups are kept as they are: an
  // AGENTS.md that is itself a link (the charter is not written then, so no import either),
  // and a memory file that links to this project's AGENTS.md (it already shows the charter).
  // The import goes only into a memory file that already exists (CLAUDE.md, then
  // .claude/CLAUDE.md, then CLAUDE.local.md): with none, Claude Code 2.1.277 and later reads
  // AGENTS.md directly (memory docs), so no new file is created.
  const MEMORY_FILES = [['CLAUDE.md'], ['.claude', 'CLAUDE.md'], ['CLAUDE.local.md']];
  // The nearest memory file above TARGET, walking up to the file system root, or only up to
  // the home folder when TARGET is inside it. In the home folder itself, .claude/CLAUDE.md is
  // the user's own file, which does not stop Claude Code from reading AGENTS.md.
  const parentMemoryFile = () => {
    // TARGET is a real path, so compare it with the real home folder (HOME may be a link).
    let home = homedir || null;
    if (home) { try { home = fs.realpathSync(home); } catch { /* keep the given path */ } }
    const underHome = home && inside(home, TARGET) !== null;
    let d = path.dirname(TARGET);
    while (true) {
      const atHome = home && samePath(d, home, pathEnv);
      const names = atHome ? [['CLAUDE.md'], ['CLAUDE.local.md']] : MEMORY_FILES;
      const hit = names.map((parts) => path.join(d, ...parts)).find((p) => { try { fs.lstatSync(p); return true; } catch { return false; } });
      if (hit) return hit;
      if ((underHome && atHome) || path.dirname(d) === d) return null;
      d = path.dirname(d);
    }
  };
  const agentsMdBlocks = () => {
    const A = path.join(TARGET, 'AGENTS.md');
    const found = MEMORY_FILES.map((parts) => path.join(TARGET, ...parts)).find((p) => { try { fs.lstatSync(p); return true; } catch { return false; } });
    const C = found || path.join(TARGET, 'CLAUDE.md');
    if (isLink(A, pathEnv)) {
      say(`kept       ${show(A)} (a link; the charter was not written through it, and no import was added: replace the link with a real AGENTS.md, or copy the block by hand)`);
      return;
    }
    writeBlock(A, charterText(), CHARTER_MARKERS, 'team charter block');
    if (isLink(C, pathEnv)) {
      // realpath, or the link text when AGENTS.md does not exist yet (a dangling link to it)
      let real = null;
      try { real = fs.realpathSync(C); } catch { try { real = path.resolve(path.dirname(C), fs.readlinkSync(C)); } catch { real = null; } }
      if (real && samePath(real, fs.existsSync(A) ? fs.realpathSync(A) : A, pathEnv)) {
        say(`kept       ${show(C)} (a link to AGENTS.md)`);
        return;
      }
    }
    if (!found) {
      // Claude Code also counts a memory file in any folder above the project; then it reads
      // that file instead of AGENTS.md, so the project gets its own CLAUDE.md with the import.
      const parent = parentMemoryFile();
      if (!parent) { say(`skipped    ${show(C)} (none exists here or in a parent folder; Claude Code 2.1.277 and later reads AGENTS.md directly)`); return; }
      writeBlock(C, importBlock('AGENTS.md'), IMPORT_MARKERS, `AGENTS.md import; ${show(parent)} in a parent folder would hide AGENTS.md`, 'AGENTS.md');
      return;
    }
    const rel = path.relative(path.dirname(C), A).split(path.sep).join('/');
    writeBlock(C, importBlock(rel), IMPORT_MARKERS, 'AGENTS.md import', rel);
  };
  const charterText = () => {
    const roster = JSON.parse(fs.readFileSync(path.join(SRC, 'roster.json'), 'utf8')).agents;
    // Roles installed now plus roles installed earlier, so adding one role later does not
    // shrink the charter to that role.
    const listed = roster.filter((a) => roles.includes(a.name) || exists(path.join(CLAUDE_DIR, 'agents', `${a.name}.md`)));
    return buildCharter(fs.readFileSync(path.join(SRC, 'templates', 'agents-md.md'), 'utf8'), listed);
  };

  const installAllFiles = () => {
    for (const r of roles) {
      if (!o.stateOnly) putFile(path.join(SRC, 'agents', r, 'agent.md'), path.join(CLAUDE_DIR, 'agents', `${r}.md`));
      seedFile(path.join(SRC, 'templates', 'agent', 'lessons.md'), path.join(STATE_DIR, 'lessons', `${r}.md`), r, { type: 'lessons', role: r, created: today, tags: ['agentic-team', 'lessons'] });
      const agentName = o.stateOnly ? `${PLUGIN_NAME}:${r}` : r;
      writeLauncher(path.join(TEAM_DIR, 'bin', r), launcherSh(agentName), true);
      writeLauncher(path.join(TEAM_DIR, 'bin', `${r}.cmd`), launcherCmd(agentName), false);
    }
    for (const tool of o.tools) {
      for (const r of roles) {
        let gen;
        try { gen = generateFor(tool, parseAgent(fs.readFileSync(path.join(SRC, 'agents', r, 'agent.md'), 'utf8'))); } catch (e) {
          if (e instanceof FrontmatterError || e instanceof AdapterError) die(`cannot generate the ${tool} file for ${r}: ${e.message} (nothing was changed)`);
          throw e;
        }
        putData(gen.text, path.join(TARGET, ...gen.path.split('/')));
      }
    }
    for (const f of fs.readdirSync(path.join(SRC, 'shared')).sort()) {
      putFile(path.join(SRC, 'shared', f), path.join(TEAM_DIR, 'shared', f));
    }
    if (MEM) { makeDir(MEM, [path.dirname(MEM)]); writeMemoryJson(); }
    seedFile(path.join(SRC, 'shared', 'board-template.md'), path.join(STATE_DIR, 'board.md'), null, { type: 'board', created: today, tags: ['agentic-team', 'board'] });
    seedFile(path.join(SRC, 'shared', 'decisions-template.md'), path.join(STATE_DIR, 'decisions.md'), null, { type: 'decisions', created: today, tags: ['agentic-team', 'decisions'] });
    putFile(path.join(SRC, 'scripts', 'board-append.mjs'), path.join(TEAM_DIR, 'bin', 'board-append.mjs'));
    putFile(path.join(SRC, 'scripts', 'hooks', 'guard.mjs'), path.join(TEAM_DIR, 'bin', 'hooks', 'guard.mjs'));
    for (const lib of ['paths.mjs', 'memory.mjs']) putFile(path.join(SRC, 'scripts', 'lib', lib), path.join(TEAM_DIR, 'bin', 'lib', lib));
    if (!o.stateOnly && !o.global && !o.noHooks) mergeSettings();
    if (o.tools.includes('codex') && !o.noHooks) codexHook();
    makeDir(path.join(TEAM_DIR, 'tmp'));
    makeDir(path.join(STATE_DIR, 'briefs'), stateStops);
    makeDir(path.join(STATE_DIR, 'plans'), stateStops);
    if (roles.includes('marketing-specialist')) makeDir(path.join(TARGET, 'drafts'));
    if (roles.includes('prompt-engineer')) makeDir(path.join(TEAM_DIR, 'prompts'));
    if (o.all && !o.stateOnly) {
      for (const sk of SKILLS) {
        const src = path.join(SRC, 'skills', sk, 'SKILL.md');
        if (fs.existsSync(src)) putFile(src, path.join(CLAUDE_DIR, 'skills', sk, 'SKILL.md'));
      }
    }
    // Last of the file steps: these edit the human's own files.
    if (!o.stateOnly && !o.global && !o.noAgentsMd) agentsMdBlocks();
  };

  mode = 'check';
  installAllFiles();
  if (conflicts.length) {
    err('error: these files exist and differ; nothing was changed. Re-run with --force to overwrite them:');
    for (const c of conflicts) err(`  ${c}`);
    return 1;
  }
  mode = 'apply';
  installAllFiles();

  // ---- summary and next steps (printed last, after the skills step) ------------
  const summary = () => {
    const shown = show(TARGET);
    const where = shown === '.' ? 'the current folder' : shown;
    out('');
    if (MEM) {
      out(`Team memory (board, decisions, lessons, briefs, plans): ${MEM}`);
      out('Existing .agentic-team/ state files are not moved there.');
      out(`Start Claude Code with --add-dir ${MEM}: in a headless test (claude -p) the agents could not read or write a memory folder outside the project without it.`);
    }
    if (o.stateOnly) {
      const n = `${roles.length} role${roles.length === 1 ? '' : 's'}`;
      if (o.dry) out(`Dry run: would create team files for ${n} in ${where}. Nothing was changed.`);
      else if (!made) out(`Nothing to create: the team files for ${n} are already in ${where}.`);
      else out(`Created team files for ${n} in ${where}. Agents and skills come from the plugin.`);
      if (!o.dry) {
        const first = roles.includes('manager') ? 'manager' : roles[0];
        out(`Next: claude --agent ${PLUGIN_NAME}:${first}${shown === '.' ? '' : ` (from ${shown})`} (tested once with --plugin-dir; marketplace install not tested)`);
        out('Add .agentic-team/ to .gitignore if you do not want it committed.');
      }
      return;
    }
    if (o.dry) {
      out(o.global
        ? `Dry run: would install ${roles.length} role${roles.length === 1 ? '' : 's'}: agents and skills in ${show(CLAUDE_DIR)}, team files in ${where}. Nothing was changed.`
        : `Dry run: would install ${roles.length} role${roles.length === 1 ? '' : 's'} into ${where}. Nothing was changed.`);
      return;
    }
    out(o.global
      ? `Installed ${roles.length} role${roles.length === 1 ? '' : 's'}: agents and skills in ${show(CLAUDE_DIR)}, team files in ${where}.`
      : `Installed ${roles.length} role${roles.length === 1 ? '' : 's'} into ${where}.`);
    const first = roles.includes('manager') ? 'manager' : roles[0];
    out(`Next: claude --agent ${first}${shown === '.' ? '' : ` (from ${shown})`}`);
    out('Direct chat: .agentic-team/bin/<role> (.agentic-team\\bin\\<role>.cmd on Windows)');
    out('Add .claude/ and .agentic-team/ to .gitignore if you do not want them committed.');
  };
  const code = await skillsStep();
  summary();
  return code;

  async function skillsStep() {
    // ---- third-party skills --------------------------------------------------
    if (o.noSkills || !cmds.length) {
      if (o.dry) out('dry run: nothing was changed');
      return 0;
    }
    out('');
    out("Third-party skills are other people's code. Read each one before you install it.");
    for (const c of cmds) out(`RUN ${c}`);
    if (o.dry) { out('dry run: nothing was changed or installed'); return 0; }

    if (olderThan(io.nodeVersion, SKILLS_NODE)) {
      err(`warning: the skills CLI declares Node ${SKILLS_NODE.join('.')} or later and this is Node ${io.nodeVersion}. The files were copied; no skill was installed. Upgrade Node, then run the RUN commands above yourself (inside ${TARGET}).`);
      return 1;
    }
    const npxCli = findNpxCli({ execPath, path, fs });
    if (!npxCli && (platform === 'win32' || !onPath('npx', { env, path, fs, platform }))) {
      err(platform === 'win32'
        ? `NOTE: npm's npx-cli.js was not found next to node.exe, so no skill was installed. Run the RUN commands above yourself in a terminal (inside ${TARGET}).`
        : `NOTE: npx was not found, so no skill was installed. Install Node.js with npm, then run the RUN commands above yourself (inside ${TARGET}).`);
      return o.yes ? 1 : 0;
    }
    if (!o.yes && !stdin.isTTY) {
      out(`Skipped third-party skills: stdin is not a terminal, so there is nobody to ask. Run the RUN commands above yourself, or run the installer again with --yes to install them, or with --no-skills to skip this step.`);
      return 0;
    }
    if (!o.yes) {
      out(`Install ${cmds.length} third-party skill${cmds.length === 1 ? '' : 's'} into ${TARGET}? [y/N] (--yes installs without asking, --no-skills skips) `);
      const answer = await readLine(stdin);
      if (!['y', 'Y', 'yes', 'YES'].includes(answer.trim())) { out('Skipped third-party skills.'); return 0; }
    }
    let failed = 0;
    for (const c of cmds) {
      if (/ -g( -y)?$/.test(c)) out(`NOTE: this command installs globally for your user, not into ${TARGET}: ${c}`);
      out(`+ (cd ${TARGET}) ${c}`);
      let status;
      try { status = runSkillCommand(c, { cwd: TARGET, execPath, npxCli, platform, spawn }); } catch (e) { err(`error: ${e.message}`); status = 1; }
      if (status !== 0) { err(`warning: command failed: ${c}`); failed++; }
    }
    if (failed) { err(`error: ${failed} skill install command${failed === 1 ? '' : 's'} failed`); return 1; }
    return 0;
  }
}

// Nearest role name by edit distance (at most 2), for a "did you mean" hint.
export function closest(name, options) {
  const dist = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return d[a.length][b.length];
  };
  let best = null;
  let bestD = 3;
  for (const o of options) { const k = dist(name, o); if (k < bestD) { best = o; bestD = k; } }
  return best;
}

// The skills CLI's declared engine (npm view skills engines, 2026-12-01: node >=22.20.0).
const SKILLS_NODE = [22, 20, 0];
export function olderThan(version, min) {
  const v = String(version).replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) { if ((v[i] || 0) !== min[i]) return (v[i] || 0) < min[i]; }
  return false;
}

function readLine(stdin) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: stdin, terminal: false });
    let done = false;
    rl.once('line', (l) => { done = true; rl.close(); resolve(l); });
    rl.once('close', () => { if (!done) resolve(''); });
  });
}

export function realIo() {
  return {
    out: (s) => process.stdout.write(`${s}\n`),
    err: (s) => process.stderr.write(`${s}\n`),
    env: process.env,
    platform: process.platform,
    homedir: os.homedir(),
    spawn: undefined,
    execPath: process.execPath,
    stdin: process.stdin,
    nodeVersion: process.versions.node,
    src: path.dirname(fileURLToPath(import.meta.url)),
  };
}

if (isMain(import.meta.url)) {
  // Output piped to a program that stops reading early (head) is not an error.
  process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(process.exitCode || 0); throw e; });
  main(process.argv.slice(2), realIo()).then(
    (code) => { process.exitCode = code; },
    (e) => { if (e instanceof Exit) process.exitCode = e.code; else { process.stderr.write(`error: ${e.message}\n`); process.exitCode = 1; } },
  );
}
