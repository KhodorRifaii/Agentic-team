#!/usr/bin/env node
// Installs Agentic-team agents into a project (or your global Claude Code folder).
// Node 20 or later, no dependencies (only the third-party skills step needs Node 22.20,
// the skills CLI's own requirement). Never overwrites lessons, board.md or decisions.md.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { CMD_RE, parseSkillsTsv } from './scripts/lib/commands.mjs';
import { guard, checkTarget, badWin32Name, samePath, Refusal } from './scripts/lib/paths.mjs';
import { findNpxCli, onPath, runSkillCommand } from './scripts/lib/npx.mjs';
import { createExclusive } from './scripts/lib/fsx.mjs';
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
  --help          show this help

Installed layout (in the target project):
  .claude/agents/<role>.md
  .claude/skills/<skill>/SKILL.md          (with --all, for assemble and new-agent)
  .agentic-team/shared/*
  .agentic-team/lessons/<role>.md
  .agentic-team/board.md, decisions.md
  .agentic-team/briefs/, plans/, prompts/ (prompts/ only with prompt-engineer)
  .agentic-team/bin/<role> and <role>.cmd  (launchers for sh and Windows)
  .agentic-team/bin/board-append.mjs       (safe one-line board and lesson append)
  drafts/                                  (only when marketing-specialist is installed)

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
  const usage = () => USAGE.replace('ROLES', allRoles.join(', '));

  let roles = [];
  const o = { all: false, target: '.', global: false, dry: false, noSkills: false, force: false, yes: false, stateOnly: false };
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
    else if (a === '--help' || a === '-h') { out(usage()); return 0; }
    else if (a.startsWith('-')) die(`unknown option: ${a} (see --help)`);
    else roles.push(a);
  }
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
  const g = (dst) => {
    try {
      guard(dst, stops, pathEnv, (dir) => (o.global && dir === CLAUDE_DIR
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
  const seedFile = (src, dst, role) => {
    g(dst);
    if (isDir(dst)) die(`is a folder, not a file: ${dst}`);
    if (exists(dst)) { say(`kept      ${show(dst)}`); return; }
    if (mode !== 'apply') return;
    if (o.dry) { out(`would create ${show(dst)}`); return; }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const text = fs.readFileSync(src, 'utf8');
    createExclusive(dst, { data: role ? text.split('ROLE-NAME').join(role) : text });
    made++;
    out(`created    ${show(dst)}`);
  };
  const makeDir = (dir) => {
    g(dir);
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

  const installAllFiles = () => {
    for (const r of roles) {
      if (!o.stateOnly) putFile(path.join(SRC, 'agents', r, 'agent.md'), path.join(CLAUDE_DIR, 'agents', `${r}.md`));
      seedFile(path.join(SRC, 'templates', 'agent', 'lessons.md'), path.join(TEAM_DIR, 'lessons', `${r}.md`), r);
      const agentName = o.stateOnly ? `${PLUGIN_NAME}:${r}` : r;
      writeLauncher(path.join(TEAM_DIR, 'bin', r), launcherSh(agentName), true);
      writeLauncher(path.join(TEAM_DIR, 'bin', `${r}.cmd`), launcherCmd(agentName), false);
    }
    for (const f of fs.readdirSync(path.join(SRC, 'shared')).sort()) {
      putFile(path.join(SRC, 'shared', f), path.join(TEAM_DIR, 'shared', f));
    }
    seedFile(path.join(SRC, 'shared', 'board-template.md'), path.join(TEAM_DIR, 'board.md'));
    seedFile(path.join(SRC, 'shared', 'decisions-template.md'), path.join(TEAM_DIR, 'decisions.md'));
    putFile(path.join(SRC, 'scripts', 'board-append.mjs'), path.join(TEAM_DIR, 'bin', 'board-append.mjs'));
    makeDir(path.join(TEAM_DIR, 'briefs'));
    makeDir(path.join(TEAM_DIR, 'plans'));
    if (roles.includes('marketing-specialist')) makeDir(path.join(TARGET, 'drafts'));
    if (roles.includes('prompt-engineer')) makeDir(path.join(TEAM_DIR, 'prompts'));
    if (o.all && !o.stateOnly) {
      for (const sk of SKILLS) {
        const src = path.join(SRC, 'skills', sk, 'SKILL.md');
        if (fs.existsSync(src)) putFile(src, path.join(CLAUDE_DIR, 'skills', sk, 'SKILL.md'));
      }
    }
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
    if (!o.yes) {
      out(`Install ${cmds.length} third-party skill${cmds.length === 1 ? '' : 's'} into ${TARGET}? [y/N] `);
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
