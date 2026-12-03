import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { main, launcherSh, launcherCmd } from '../install.mjs';
import { ROOT, tmpDir, repoCopy, badCommands } from './helpers.mjs';

async function run(args, over = {}) {
  const outLines = [];
  const errLines = [];
  const io = {
    out: (s) => outLines.push(s),
    err: (s) => errLines.push(s),
    env: {},
    platform: process.platform,
    homedir: tmpDir('agentic-home-'),
    spawn: () => { throw new Error('runner must not be called'); },
    execPath: process.execPath,
    stdin: Readable.from([]),
    nodeVersion: '22.20.0',
    src: ROOT,
    ...over,
  };
  let code;
  try { code = await main(args, io); } catch (e) { if (typeof e.code === 'number') code = e.code; else throw e; }
  return { code, out: outLines.join('\n'), err: errLines.join('\n'), io };
}

function tree(dir) {
  const outList = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      outList.push(path.relative(dir, p));
      if (e.isDirectory()) walk(p);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return outList.sort();
}

// Number of distinct install commands (the installer runs a command shared by two roles once).
function tsvRows(only) {
  const cmds = new Set();
  for (const r of only ? [only] : fs.readdirSync(path.join(ROOT, 'agents'))) {
    const t = path.join(ROOT, 'agents', r, 'skills.tsv');
    if (fs.existsSync(t)) for (const l of fs.readFileSync(t, 'utf8').split(/\r?\n/).slice(1)) if (l.trim() !== '') cmds.add(l.split('\t')[3]);
  }
  return cmds.size;
}

test('win5: launchers only run claude --agent <role> from the project root', () => {
  assert.equal(launcherSh('qa-engineer'), '#!/bin/sh\ncd "$(dirname "$0")/../.."\nexec claude --agent qa-engineer "$@"\n');
  const cmd = launcherCmd('qa-engineer');
  assert.ok(cmd.includes('\r\n'), 'cmd launcher uses CRLF');
  assert.equal(cmd.split('\r\n').filter((l) => /claude/.test(l)).join(), 'call claude --agent qa-engineer %*');
  assert.match(cmd, /pushd "%~dp0\.\.\\\.\." \|\| exit \/b 1/);
  assert.match(cmd, /popd/);
});

test('install --all --no-skills writes agents, shared files, sh and cmd launchers', async () => {
  const t = tmpDir();
  const r = await run(['--all', '--no-skills', '--target', t]);
  assert.equal(r.code, 0, r.err);
  const files = tree(t);
  for (const f of ['.claude/agents/manager.md', '.claude/skills/assemble/SKILL.md', '.agentic-team/board.md',
    '.agentic-team/decisions.md', '.agentic-team/bin/qa-engineer', '.agentic-team/bin/qa-engineer.cmd',
    '.agentic-team/lessons/qa-engineer.md', '.agentic-team/bin/board-append.mjs', '.agentic-team/briefs', '.agentic-team/plans', 'drafts']) {
    assert.ok(files.includes(path.join(...f.split('/'))), `missing ${f}`);
  }
  if (process.platform !== 'win32') assert.ok(fs.statSync(path.join(t, '.agentic-team', 'bin', 'manager')).mode & 0o111);
  assert.ok(!fs.readFileSync(path.join(t, '.agentic-team', 'lessons', 'manager.md'), 'utf8').includes('ROLE-NAME'));
});

test('win5: chmod is skipped on win32 by platform check', { skip: process.platform === 'win32' }, async () => {
  const t = tmpDir();
  const r = await run(['manager', '--no-skills', '--target', t], { platform: 'win32' });
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.statSync(path.join(t, '.agentic-team', 'bin', 'manager')).mode & 0o111, 0);
});

test('drafts/ only with marketing-specialist', async () => {
  const t = tmpDir();
  await run(['qa-engineer', '--no-skills', '--target', t]);
  assert.equal(fs.existsSync(path.join(t, 'drafts')), false);
});

test('dry run names both launchers, prints one RUN line per distinct install command and changes nothing', async () => {
  const t = path.join(tmpDir(), 'new project');
  const r = await run(['--all', '--dry-run', '--target', t]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /would write launcher .*bin[\\/]manager$/m);
  assert.match(r.out, /would write launcher .*bin[\\/]manager\.cmd$/m);
  assert.equal((r.out.match(/^RUN /gm) || []).length, tsvRows());
  assert.equal(fs.existsSync(t), false);
});

test('conflict pre-check changes nothing; --force overwrites; lessons, board and decisions are never overwritten', async () => {
  const t = tmpDir();
  fs.mkdirSync(path.join(t, '.claude', 'agents'), { recursive: true });
  fs.writeFileSync(path.join(t, '.claude', 'agents', 'manager.md'), 'mine');
  fs.mkdirSync(path.join(t, '.agentic-team', 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(t, '.agentic-team', 'lessons', 'manager.md'), 'my lessons');
  fs.writeFileSync(path.join(t, '.agentic-team', 'board.md'), 'my board');
  const before = tree(t);
  const r = await run(['manager', '--no-skills', '--target', t]);
  assert.equal(r.code, 1);
  assert.match(r.err, /exist and differ; nothing was changed/);
  assert.deepEqual(tree(t), before);
  const f = await run(['manager', '--no-skills', '--force', '--target', t]);
  assert.equal(f.code, 0, f.err);
  assert.notEqual(fs.readFileSync(path.join(t, '.claude', 'agents', 'manager.md'), 'utf8'), 'mine');
  assert.equal(fs.readFileSync(path.join(t, '.agentic-team', 'lessons', 'manager.md'), 'utf8'), 'my lessons');
  assert.equal(fs.readFileSync(path.join(t, '.agentic-team', 'board.md'), 'utf8'), 'my board');
});

test('win3: symlinked target, symlinked folder inside it and file-where-folder-needed are refused, even with --force', { skip: process.platform === 'win32' }, async () => {
  const base = tmpDir();
  fs.mkdirSync(path.join(base, 'real'));
  fs.symlinkSync(path.join(base, 'real'), path.join(base, 'link'));
  let r = await run(['manager', '--no-skills', '--force', '--target', path.join(base, 'link')]);
  assert.equal(r.code, 1);
  assert.match(r.err, /symlinked target/);
  assert.deepEqual(tree(path.join(base, 'real')), []);

  const t = tmpDir();
  const away = tmpDir();
  fs.symlinkSync(away, path.join(t, '.agentic-team'));
  r = await run(['manager', '--no-skills', '--force', '--target', t]);
  assert.equal(r.code, 1);
  assert.match(r.err, /refusing to write through a symlink/);
  assert.deepEqual(tree(away), []);

  const t2 = tmpDir();
  fs.writeFileSync(path.join(t2, '.claude'), 'a file');
  r = await run(['manager', '--no-skills', '--target', t2]);
  assert.equal(r.code, 1);
  assert.match(r.err, /not a folder/);
  assert.deepEqual(tree(t2), ['.claude']);
});

test('win6: --global uses the injected home folder, never HOME, and honours CLAUDE_CONFIG_DIR', async () => {
  const t = tmpDir();
  const home = tmpDir('agentic-home-');
  const bogus = tmpDir('agentic-bogus-');
  let r = await run(['manager', '--global', '--no-skills', '--target', t], { homedir: home, env: { HOME: bogus, USERPROFILE: bogus } });
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.existsSync(path.join(home, '.claude', 'agents', 'manager.md')));
  assert.deepEqual(tree(bogus), []);
  assert.ok(fs.existsSync(path.join(t, '.agentic-team', 'board.md')), 'team state stays in the target');
  assert.equal(fs.existsSync(path.join(t, '.claude')), false);

  const cfg = path.join(tmpDir('agentic-cfg-'), 'claude-work');
  r = await run(['manager', '--global', '--no-skills', '--target', tmpDir()], { homedir: home, env: { CLAUDE_CONFIG_DIR: cfg } });
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.existsSync(path.join(cfg, 'agents', 'manager.md')));
});

test('win3: a symlinked user Claude folder is refused under --global with the --force hint', { skip: process.platform === 'win32' }, async () => {
  const home = tmpDir('agentic-home-');
  const away = tmpDir();
  fs.symlinkSync(away, path.join(home, '.claude'));
  const r = await run(['manager', '--global', '--no-skills', '--force', '--target', tmpDir()], { homedir: home });
  assert.equal(r.code, 1);
  assert.match(r.err, /--force will not help/);
  assert.deepEqual(tree(away), []);
});

test('win4: a CRLF skills.tsv installs; a bad command in a tsv is refused before anything is written', async () => {
  const src = repoCopy();
  const tsv = path.join(src, 'agents', 'qa-engineer', 'skills.tsv');
  fs.writeFileSync(tsv, fs.readFileSync(tsv, 'utf8').replace(/\n/g, '\r\n'));
  const t = tmpDir();
  let r = await run(['qa-engineer', '--dry-run', '--target', t], { src });
  assert.equal(r.code, 0, r.err);
  assert.equal((r.out.match(/^RUN npx -y skills@1.10.0 add \S+ --skill \S+ -y$/gm) || []).length, tsvRows('qa-engineer'));

  for (const bad of badCommands().slice(0, 12)) {
    const lines = fs.readFileSync(tsv, 'utf8').split(/\r?\n/);
    const cols = lines[1].split('\t');
    cols[3] = bad;
    const copy = repoCopy();
    fs.writeFileSync(path.join(copy, 'agents', 'qa-engineer', 'skills.tsv'), [lines[0], cols.join('\t'), ''].join('\n'));
    const t2 = tmpDir();
    r = await run(['qa-engineer', '--yes', '--target', t2], { src: copy });
    if (cols.length === 5 && !bad.includes('\t')) {
      assert.equal(r.code, 1, bad);
      assert.match(r.err, /refusing install command|expected 5/);
      assert.deepEqual(tree(t2), [], `wrote files for: ${bad}`);
    }
  }
});

test('win1: skill commands go to the runner as an args array with cwd = target and stdin closed', async () => {
  const t = tmpDir();
  const calls = [];
  const spawn = (file, args, opts) => { calls.push({ file, args, opts }); return { status: 0 }; };
  const r = await run(['qa-engineer', '--yes', '--target', t], { spawn });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.length, tsvRows('qa-engineer'));
  for (const c of calls) {
    assert.equal(c.file, process.execPath);
    assert.match(c.args[0], /npx-cli\.js$/);
    assert.equal(c.opts.shell, false);
    assert.equal(c.opts.cwd, t);
    assert.equal(c.opts.stdio[0], 'ignore');
  }
});

test('without --yes an empty answer skips skills', async () => {
  const t = tmpDir();
  const r = await run(['qa-engineer', '--target', t], { stdin: Object.assign(Readable.from([]), { isTTY: true }) });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Skipped third-party skills\./);
});

test('usage errors: no role exits 2; unknown option and bad role exit 1', async () => {
  assert.equal((await run([])).code, 2);
  assert.equal((await run(['--bogus'])).code, 1);
  assert.equal((await run(['../x'])).code, 1);
  assert.equal((await run(['con'])).code, 1);
  assert.equal((await run(['nope-role'])).code, 1);
});

test('engines: on Node older than 22.20 the files are copied, the skill step is skipped with a warning, exit 1', async () => {
  const t = tmpDir();
  const r = await run(['qa-engineer', '--yes', '--target', t], { nodeVersion: '20.11.1' });
  assert.equal(r.code, 1);
  assert.match(r.err, /declares Node 22\.20\.0 or later and this is Node 20\.11\.1/);
  assert.ok(fs.existsSync(path.join(t, '.claude', 'agents', 'qa-engineer.md')));
  const ok = await run(['qa-engineer', '--no-skills', '--target', tmpDir()], { nodeVersion: '18.0.0' });
  assert.equal(ok.code, 0, ok.err);
});

test('win6: a relative CLAUDE_CONFIG_DIR is refused under --global and nothing is written', async () => {
  const t = tmpDir();
  const r = await run(['manager', '--global', '--no-skills', '--target', t], { env: { CLAUDE_CONFIG_DIR: 'rel/dir' } });
  assert.equal(r.code, 1);
  assert.match(r.err, /must be an absolute path/);
  assert.deepEqual(tree(t), []);
});

test('win1: without npx-cli.js on win32 the installer stops with a clear note and never spawns', async () => {
  const t = tmpDir();
  const r = await run(['qa-engineer', '--yes', '--target', t], { platform: 'win32', execPath: path.join(tmpDir(), 'node.exe') });
  assert.equal(r.code, 1);
  assert.match(r.err, /npx-cli\.js was not found next to node\.exe/);
});

test('win1: without npx-cli.js off Windows, npx on PATH is run directly with an args array and no shell', { skip: process.platform === 'win32' }, async () => {
  const t = tmpDir();
  const bin = tmpDir('agentic-bin-');
  fs.writeFileSync(path.join(bin, 'npx'), '');
  const calls = [];
  const spawn = (file, args, opts) => { calls.push({ file, args, opts }); return { status: 0 }; };
  const r = await run(['qa-engineer', '--yes', '--target', t], { platform: 'linux', execPath: path.join(tmpDir(), 'node'), env: { PATH: bin }, spawn });
  assert.equal(r.code, 0, r.err);
  assert.ok(calls.length > 0);
  for (const c of calls) {
    assert.equal(c.file, 'npx');
    assert.equal(c.args[0], '-y');
    assert.equal(c.opts.shell, false);
  }
  const none = await run(['qa-engineer', '--target', tmpDir()], { platform: 'linux', execPath: path.join(tmpDir(), 'node'), env: { PATH: tmpDir() } });
  assert.equal(none.code, 0);
  assert.match(none.err, /npx was not found/);
});

test('install ends with a summary and next steps, with paths relative to the current folder', async () => {
  const base = tmpDir();
  const t = path.join(base, 'proj');
  const r = await run(['--all', '--no-skills', '--target', t], { cwd: base });
  assert.equal(r.code, 0, r.err);
  const tail = r.out.split('\n').slice(-4);
  assert.deepEqual(tail, [
    'Installed 5 roles into proj.',
    'Next: claude --agent manager (from proj)',
    'Direct chat: .agentic-team/bin/<role> (.agentic-team\\bin\\<role>.cmd on Windows)',
    'Add .claude/ and .agentic-team/ to .gitignore if you do not want them committed.',
  ]);
  assert.match(r.out, new RegExp(`^copied     ${path.join('proj', '.claude', 'agents', 'manager.md').replace(/\\/g, '\\\\')}$`, 'm'));
  const here = await run(['qa-engineer', '--no-skills', '--force', '--target', t], { cwd: t });
  assert.ok(here.out.includes('Installed 1 role into the current folder.') && here.out.includes('Next: claude --agent qa-engineer\n'), here.out);
  assert.ok(!here.out.includes('..'), 'no double dot');
});

test('dry run ends with a one-line summary and changes nothing', async () => {
  const base = tmpDir();
  const r = await run(['manager', '--dry-run', '--target', path.join(base, 'p')], { cwd: base });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.split('\n').at(-1), 'Dry run: would install 1 role into p. Nothing was changed.');
  assert.equal(fs.existsSync(path.join(base, 'p')), false);
});

test('a mistyped role gets a did-you-mean hint; a far-off name gets none', async () => {
  let r = await run(['managr']);
  assert.equal(r.code, 1);
  assert.match(r.err, /unknown role: managr .*Did you mean manager\?$/);
  r = await run(['qa-enginer']);
  assert.match(r.err, /Did you mean qa-engineer\?$/);
  r = await run(['wizard']);
  assert.equal(r.code, 1);
  assert.ok(!/Did you mean/.test(r.err), r.err);
});

test('outside the current folder, paths inside the home folder are shown as ~/...', async () => {
  const home = tmpDir('agentic-home-');
  const t = path.join(home, 'work', 'proj');
  const r = await run(['manager', '--no-skills', '--target', t], { cwd: tmpDir(), homedir: home });
  assert.equal(r.code, 0, r.err);
  const short = `~${path.sep}${path.join('work', 'proj')}`;
  assert.ok(r.out.includes(`Installed 1 role into ${short}.`), r.out);
  assert.ok(!r.out.includes(home), 'the home folder path is never printed');
});

test('a global dry run names both places: the user Claude folder and the team files in the target', async () => {
  const home = tmpDir('agentic-home-');
  const base = tmpDir();
  const r = await run(['--all', '--global', '--dry-run', '--target', path.join(base, 'p')], { cwd: base, homedir: home });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.split('\n').at(-1), `Dry run: would install 5 roles: agents and skills in ~${path.sep}.claude, team files in p. Nothing was changed.`);
  assert.equal(fs.existsSync(path.join(home, '.claude')), false);
});

// ---- --state-only (the plugin route's init) -------------------------------------
import crypto from 'node:crypto';
function hashes(dir) {
  const h = {};
  for (const rel of tree(dir)) {
    const p = path.join(dir, rel);
    h[rel] = fs.lstatSync(p).isDirectory() ? 'dir' : crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  }
  return h;
}

test('state-only: creates the team files and drafts/, no .claude/, plugin-scoped launchers, no skill command', async () => {
  const t = tmpDir();
  const spawn = () => { throw new Error('runner must not be called in state-only mode'); };
  const r = await run(['--all', '--state-only', '--yes', '--target', t], { spawn });
  assert.equal(r.code, 0, r.err);
  const files = tree(t);
  assert.ok(!files.some((f) => f.startsWith('.claude')), 'no .claude files');
  for (const f of ['.agentic-team/board.md', '.agentic-team/decisions.md', '.agentic-team/shared/approvals.md', '.agentic-team/shared/agent-rules.md',
    '.agentic-team/lessons/manager.md', '.agentic-team/lessons/prompt-engineer.md', '.agentic-team/briefs', '.agentic-team/plans',
    '.agentic-team/bin/manager', '.agentic-team/bin/manager.cmd', '.agentic-team/bin/board-append.mjs', 'drafts']) {
    assert.ok(files.includes(path.join(...f.split('/'))), `missing ${f}`);
  }
  assert.ok(fs.readFileSync(path.join(t, '.agentic-team', 'bin', 'qa-engineer'), 'utf8').includes('exec claude --agent agentic-team:qa-engineer "$@"'));
  assert.ok(fs.readFileSync(path.join(t, '.agentic-team', 'bin', 'qa-engineer.cmd'), 'utf8').includes('call claude --agent agentic-team:qa-engineer %*'));
  assert.doesNotMatch(r.out, /^RUN /m);
  assert.match(r.out, /tested once with --plugin-dir; marketplace install not tested/);
});

test('state-only: a second run changes nothing; an existing board.md stays byte-identical', async () => {
  const t = tmpDir();
  fs.mkdirSync(path.join(t, '.agentic-team'), { recursive: true });
  fs.writeFileSync(path.join(t, '.agentic-team', 'board.md'), 'my own board\n');
  assert.equal((await run(['--all', '--state-only', '--target', t])).code, 0);
  const first = hashes(t);
  assert.equal(fs.readFileSync(path.join(t, '.agentic-team', 'board.md'), 'utf8'), 'my own board\n');
  const again = await run(['--all', '--state-only', '--target', t]);
  assert.equal(again.code, 0, again.err);
  assert.deepEqual(hashes(t), first);
});

test('state-only: dry run lists the writes and changes nothing', async () => {
  const base = tmpDir();
  const t = path.join(base, 'p');
  const r = await run(['--all', '--state-only', '--dry-run', '--target', t], { cwd: base });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /would create .*board\.md$/m);
  assert.match(r.out, /would write launcher .*manager\.cmd$/m);
  assert.equal(r.out.split('\n').at(-1), 'Dry run: would create team files for 5 roles in p. Nothing was changed.');
  assert.equal(fs.existsSync(t), false);
});

test('state-only: an existing shared file that differs is a conflict without --force', async () => {
  const t = tmpDir();
  fs.mkdirSync(path.join(t, '.agentic-team', 'shared'), { recursive: true });
  fs.writeFileSync(path.join(t, '.agentic-team', 'shared', 'approvals.md'), 'mine\n');
  const r = await run(['--all', '--state-only', '--target', t]);
  assert.equal(r.code, 1);
  assert.match(r.err, /exist and differ; nothing was changed/);
  assert.equal(fs.readFileSync(path.join(t, '.agentic-team', 'shared', 'approvals.md'), 'utf8'), 'mine\n');
  assert.equal((await run(['--all', '--state-only', '--force', '--target', t])).code, 0);
  assert.notEqual(fs.readFileSync(path.join(t, '.agentic-team', 'shared', 'approvals.md'), 'utf8'), 'mine\n');
});

test('state-only: refuses a target inside the plugin root, and --global', async () => {
  const src = repoCopy();
  for (const t of [src, path.join(src, 'scripts'), path.join(src, 'new-folder')]) {
    const r = await run(['--all', '--state-only', '--target', t], { src });
    assert.equal(r.code, 1, t);
    assert.match(r.err, /inside the plugin or repo folder/);
  }
  assert.equal(fs.existsSync(path.join(src, 'new-folder')), false);
  assert.equal(fs.existsSync(path.join(src, '.agentic-team')), false);
  const g = await run(['--all', '--state-only', '--global', '--target', tmpDir()]);
  assert.equal(g.code, 1);
  assert.match(g.err, /do not go together/);
});

test('state-only: a symlinked board.md or .agentic-team folder is refused', { skip: process.platform === 'win32' && 'creating symlinks needs extra rights on Windows' }, async () => {
  const t = tmpDir();
  const away = tmpDir();
  fs.writeFileSync(path.join(away, 'board.md'), 'away\n');
  fs.mkdirSync(path.join(t, '.agentic-team'));
  fs.symlinkSync(path.join(away, 'board.md'), path.join(t, '.agentic-team', 'board.md'));
  let r = await run(['--all', '--state-only', '--force', '--target', t]);
  assert.equal(r.code, 1);
  assert.match(r.err, /symlink/);
  assert.equal(fs.readFileSync(path.join(away, 'board.md'), 'utf8'), 'away\n');
  const t2 = tmpDir();
  fs.symlinkSync(away, path.join(t2, '.agentic-team'));
  r = await run(['--all', '--state-only', '--target', t2]);
  assert.equal(r.code, 1);
  assert.deepEqual(fs.readdirSync(away), ['board.md']);
});

test('state-only: a second run says nothing was created; the root and the home folder are refused, also in a dry run', async () => {
  const t = tmpDir();
  await run(['--all', '--state-only', '--target', t]);
  const again = await run(['--all', '--state-only', '--target', t]);
  assert.match(again.out, /Nothing to create: the team files for 5 roles are already in /);
  assert.doesNotMatch(again.out, /Created team files/);
  const home = tmpDir('agentic-home-');
  for (const target of [path.parse(process.cwd()).root, home]) {
    const r = await run(['--all', '--state-only', '--dry-run', '--target', target], { homedir: home });
    assert.equal(r.code, 1, target);
    assert.match(r.err, /refusing the file system root or the home folder/);
  }
  assert.deepEqual(fs.readdirSync(home), []);
});

test('normal install also refuses the file system root and the home folder', async () => {
  const home = tmpDir('agentic-home-');
  for (const target of [path.parse(process.cwd()).root, home]) {
    const r = await run(['manager', '--no-skills', '--dry-run', '--target', target], { homedir: home });
    assert.equal(r.code, 1, target);
    assert.match(r.err, /refusing the file system root or the home folder/);
  }
  const g = await run(['manager', '--global', '--no-skills', '--target', home], { homedir: home });
  assert.equal(g.code, 1);
  assert.deepEqual(fs.readdirSync(home), []);
});

test('.agentic-team/prompts/ is created only when prompt-engineer is installed (both routes)', async () => {
  const t = tmpDir();
  await run(['qa-engineer', '--no-skills', '--target', t]);
  assert.equal(fs.existsSync(path.join(t, '.agentic-team', 'prompts')), false);
  const t2 = tmpDir();
  const r = await run(['prompt-engineer', '--no-skills', '--target', t2]);
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.lstatSync(path.join(t2, '.agentic-team', 'prompts')).isDirectory());
  const t3 = tmpDir();
  await run(['--all', '--state-only', '--target', t3]);
  assert.ok(fs.lstatSync(path.join(t3, '.agentic-team', 'prompts')).isDirectory());
});

test('a folder stored as NFD (café) and typed as NFC installs, not "symlinked target" (macOS)', { skip: process.platform !== 'darwin' && 'NFC/NFD name folding is a macOS file-system behaviour' }, async () => {
  const base = tmpDir();
  fs.mkdirSync(path.join(base, 'café'));
  const r = await run(['manager', '--no-skills', '--yes', '--target', path.join(base, 'café')]);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.err, /symlinked target/);
  assert.ok(fs.existsSync(path.join(base, 'café', '.claude', 'agents', 'manager.md')));
});

// Windows only: real junctions (no admin rights needed) must be refused like symlinks.
test('win32 junctions: a junction target and a junction .agentic-team folder are refused', { skip: process.platform !== 'win32' && 'junctions exist only on Windows' }, async () => {
  const base = tmpDir();
  fs.mkdirSync(path.join(base, 'real'));
  fs.symlinkSync(path.join(base, 'real'), path.join(base, 'jt'), 'junction');
  let r = await run(['manager', '--no-skills', '--force', '--target', path.join(base, 'jt')]);
  assert.equal(r.code, 1);
  assert.match(r.err, /symlinked target|symlink|junction/);
  assert.match(r.err, /or the file system has no stable file ids/);
  assert.deepEqual(tree(path.join(base, 'real')), []);

  const t = tmpDir();
  const away = tmpDir();
  fs.symlinkSync(away, path.join(t, '.agentic-team'), 'junction');
  r = await run(['manager', '--no-skills', '--force', '--target', t]);
  assert.equal(r.code, 1);
  assert.match(r.err, /symlink|junction/);
  assert.deepEqual(tree(away), []);
});

// Windows only: the generated .cmd launcher starts `claude --agent <role>` from the
// project folder and passes its arguments on. A stub claude.cmd stands in for Claude
// Code, so no model is started.
test('win32 launcher: manager.cmd calls claude --agent manager with its arguments from the project folder', { skip: process.platform !== 'win32' && 'the .cmd launcher runs only on Windows' }, async () => {
  const { spawnSync } = await import('node:child_process');
  const proj = tmpDir();
  const r = await run(['manager', '--no-skills', '--yes', '--target', proj]);
  assert.equal(r.code, 0, r.err);
  const stub = tmpDir();
  fs.writeFileSync(path.join(stub, 'claude.cmd'), ['@echo off', 'echo STUB %*', 'cd', ''].join('\r\n'));
  const env = { ...process.env };
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  env[key] = `${stub};${env[key] || ''}`;
  const launcher = path.join(proj, '.agentic-team', 'bin', 'manager.cmd');
  const res = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', launcher, '--version'], { env, encoding: 'utf8', cwd: stub });
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.split(/\r?\n/).filter(Boolean);
  assert.equal(lines[0], 'STUB --agent manager --version');
  assert.equal(fs.realpathSync.native(lines[1]).toLowerCase(), fs.realpathSync.native(proj).toLowerCase());
});

test('skills: a command listed by two roles runs once and the count matches', async () => {
  const copy = repoCopy();
  const mgr = fs.readFileSync(path.join(copy, 'agents', 'manager', 'skills.tsv'), 'utf8').split('\n');
  const qaFile = path.join(copy, 'agents', 'qa-engineer', 'skills.tsv');
  fs.writeFileSync(qaFile, fs.readFileSync(qaFile, 'utf8').replace(/\n?$/, '\n') + mgr[1] + '\n');
  const dupCmd = mgr[1].split('\t')[3];
  const r = await run(['manager', 'qa-engineer', '--dry-run', '--target', tmpDir()], { src: copy });
  assert.equal(r.code, 0, r.err);
  const runs = r.out.split('\n').filter((l) => l.startsWith('RUN '));
  assert.equal(runs.filter((l) => l === `RUN ${dupCmd}`).length, 1);
  assert.equal(new Set(runs).size, runs.length);
  const ask = await run(['manager', 'qa-engineer', '--target', tmpDir()], { src: copy, stdin: Object.assign(Readable.from(['n\n']), { isTTY: true }), execPath: process.execPath, env: { PATH: path.dirname(process.execPath) } });
  const m = ask.out.match(/Install (\d+) third-party skills? into/);
  assert.ok(m, ask.out);
  assert.equal(Number(m[1]), runs.length);
});

test('a stray positional argument with --all is an error with a --target hint, and nothing is written', async () => {
  const cwd = tmpDir();
  const r = await run(['--all', '--no-skills', 'some/folder'], { cwd });
  assert.equal(r.code, 1);
  assert.match(r.err, /unexpected argument with --all: some\/folder \(to install into a folder, use --target some\/folder\)/);
});

test('without --yes and without a terminal on stdin the skill step is skipped, not waited on', async () => {
  const copy = tmpDir();
  fs.cpSync(ROOT, copy, { recursive: true, filter: (f) => !f.includes('node_modules') && !f.includes('.git') });
  let asked = false;
  const never = new Readable({ read() { asked = true; } }); // stays open, like a headless run
  const r = await run(['manager', 'qa-engineer', '--target', tmpDir()], { src: copy, stdin: never, execPath: process.execPath, env: { PATH: path.dirname(process.execPath) } });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Skipped third-party skills: stdin is not a terminal/);
  assert.match(r.out, /--yes/);
  assert.equal(asked, false);
});
