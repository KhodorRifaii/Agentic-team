import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { CMD_RE, commandTokens, parseSkillsTsv, splitLines } from '../scripts/lib/commands.mjs';
import { guard, checkTarget, isLink, badWin32Name, pathKey, Refusal } from '../scripts/lib/paths.mjs';
import { runSkillCommand, npxCliCandidates, findNpxCli, onPath } from '../scripts/lib/npx.mjs';
import { createExclusive } from '../scripts/lib/fsx.mjs';
import { badCommands, goodCommands, fakeFs, tmpDir, ROOT } from './helpers.mjs';

// ---- commands ---------------------------------------------------------------

test('CMD_RE refuses every line of bad-commands.txt and accepts good-commands.txt', () => {
  const bad = badCommands();
  assert.ok(bad.length >= 20);
  for (const c of bad) assert.equal(CMD_RE.test(c), false, `accepted: ${c}`);
  for (const c of goodCommands()) assert.equal(CMD_RE.test(c), true, `refused: ${c}`);
});

test('CMD_RE is defined once, in scripts/lib/commands.mjs', () => {
  assert.ok(fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'commands.mjs'), 'utf8').includes(' add [A-Za-z0-9][A-Za-z0-9._-]*\\/'), 'the needle matches the real pattern');
  const files = ['install.mjs', ...fs.readdirSync(path.join(ROOT, 'scripts')).filter((f) => f.endsWith('.mjs')).map((f) => `scripts/${f}`)];
  for (const f of files) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.equal(text.includes(' add [A-Za-z0-9][A-Za-z0-9._-]*\\/'), false, `${f} has its own copy of the pattern`);
  }
});

test('commandTokens returns an array and throws for bad commands', () => {
  assert.deepEqual(commandTokens('npx -y skills@1.10.0 add a/b --skill c -y'), ['npx', '-y', 'skills@1.10.0', 'add', 'a/b', '--skill', 'c', '-y']);
  for (const c of badCommands()) assert.throws(() => commandTokens(c));
});

test('parseSkillsTsv accepts CRLF, skips blank lines, reports wrong column counts', () => {
  const crlf = 'skill\tsource\tlicence\tinstall_command\twhy\r\na\tb\tMIT\tnpx -y skills@1.10.0 add a/b\twhy\r\n\r\n';
  const r = parseSkillsTsv(crlf);
  assert.deepEqual(r.header, ['skill', 'source', 'licence', 'install_command', 'why']);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].cols[3], 'npx -y skills@1.10.0 add a/b');
  assert.equal(r.rows[0].cols[4], 'why');
  const four = parseSkillsTsv('h\na\tb\tc\td\n', 'x.tsv');
  assert.match(four.errors[0], /x\.tsv line 2: expected 5 tab-separated columns, found 4/);
  assert.deepEqual(parseSkillsTsv('').rows, []);
  assert.deepEqual(splitLines('a\r\nb\nc'), ['a', 'b', 'c']);
});

// ---- npx runner (Windows item 1) ----------------------------------------------

test('win1: runSkillCommand calls the runner with node, npx-cli.js and an args array, no shell', () => {
  const calls = [];
  const spawn = (file, args, opts) => { calls.push({ file, args, opts }); return { status: 0 }; };
  const st = runSkillCommand('npx -y skills@1.10.0 add a/b --skill c -g -y', { cwd: 'C:\\proj', execPath: 'C:\\node\\node.exe', npxCli: 'C:\\node\\npx-cli.js', spawn });
  assert.equal(st, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'C:\\node\\node.exe');
  assert.ok(Array.isArray(calls[0].args));
  assert.deepEqual(calls[0].args, ['C:\\node\\npx-cli.js', '-y', 'skills@1.10.0', 'add', 'a/b', '--skill', 'c', '-g', '-y']);
  assert.equal(calls[0].opts.shell, false);
  assert.equal(calls[0].opts.cwd, 'C:\\proj');
  assert.equal(calls[0].opts.stdio[0], 'ignore');
});

test('win1: every bad-commands.txt line is refused before the runner is reached', () => {
  let called = 0;
  const spawn = () => { called++; return { status: 0 }; };
  for (const c of badCommands()) {
    assert.throws(() => runSkillCommand(c, { cwd: '/p', execPath: '/n', npxCli: '/x', spawn }));
  }
  assert.equal(called, 0);
});

test('win1: npx-cli.js candidates cover the Windows and POSIX npm layouts', () => {
  const w = npxCliCandidates('C:\\Program Files\\nodejs\\node.exe', path.win32);
  assert.equal(w[0], 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js');
  const u = npxCliCandidates('/usr/local/bin/node', path.posix);
  assert.equal(u[1], '/usr/local/lib/node_modules/npm/bin/npx-cli.js');
  const f = fakeFs({ 'C:\\n': { type: 'dir' }, 'C:\\n\\node_modules': { type: 'dir' }, 'C:\\n\\node_modules\\npm': { type: 'dir' }, 'C:\\n\\node_modules\\npm\\bin': { type: 'dir' }, 'C:\\n\\node_modules\\npm\\bin\\npx-cli.js': { type: 'file' } });
  assert.equal(findNpxCli({ execPath: 'C:\\n\\node.exe', path: path.win32, fs: f }), 'C:\\n\\node_modules\\npm\\bin\\npx-cli.js');
  assert.equal(findNpxCli({ execPath: 'C:\\m\\node.exe', path: path.win32, fs: f }), null);
});

// ---- paths (Windows items 2 and 3) -------------------------------------------

const W = (entries) => ({ fs: fakeFs(entries), path: path.win32, platform: 'win32' });

test('win2: reserved names and trailing dots or spaces are refused', () => {
  for (const n of ['CON', 'con', 'nul.txt', 'PRN', 'aux', 'COM1', 'lpt9.md', 'x.', 'x ']) assert.ok(badWin32Name(n), n);
  for (const n of ['console', 'com10', 'lpt', 'agents', 'a.b']) assert.equal(badWin32Name(n), null, n);
  assert.throws(() => checkTarget('C:\\work\\CON\\proj', W({})), Refusal);
  assert.throws(() => checkTarget('C:\\work\\proj.', W({})), Refusal);
  assert.doesNotThrow(() => checkTarget('C:\\work\\proj', W({})));
});

test('win2: drive letters, UNC paths and case-insensitive keys', () => {
  const env = W({});
  assert.equal(pathKey('C:\\Work\\Proj\\', env), 'c:\\work\\proj');
  assert.equal(pathKey('c:\\work\\proj', env), pathKey('C:\\WORK\\PROJ', env));
  assert.equal(pathKey('\\\\Server\\Share\\P', env), '\\\\server\\share\\p');
  // guard stops at the target even when the case differs
  const env2 = W({ 'C:\\work': { type: 'dir' }, 'C:\\work\\proj': { type: 'dir' } });
  assert.doesNotThrow(() => guard('C:\\Work\\Proj\\.claude\\agents\\x.md', ['C:\\work\\proj'], env2));
  // UNC: walks up to the share root without error
  const env3 = W({ '\\\\srv\\share\\p': { type: 'dir' } });
  assert.doesNotThrow(() => guard('\\\\srv\\share\\p\\.claude\\a.md', ['\\\\srv\\share\\p'], env3));
});

test('win2: case-only difference on darwin is the same path', () => {
  const env = { fs, path: path.posix, platform: 'darwin' };
  assert.equal(pathKey('/x/Agents', env), pathKey('/x/agents', env));
  const lin = { fs, path: path.posix, platform: 'linux' };
  assert.notEqual(pathKey('/x/Agents', lin), pathKey('/x/agents', lin));
});

test('win3: a junction that lstat reports as a plain folder is still refused', () => {
  const env = W({
    'C:\\p': { type: 'dir' },
    'C:\\elsewhere': { type: 'dir' },
    'C:\\p\\.claude': { type: 'junction', to: 'C:\\elsewhere' },
  });
  assert.equal(isLink('C:\\p\\.claude', env), true);
  assert.throws(() => guard('C:\\p\\.claude\\agents\\x.md', ['C:\\p'], env), /symlink/);
});

test('win3: a symlinked parent, a symlinked file and a file-where-folder-needed are refused', () => {
  const env = W({
    'C:\\p': { type: 'dir' },
    'C:\\o': { type: 'dir' },
    'C:\\p\\.agentic-team': { type: 'link', to: 'C:\\o' },
    'C:\\p\\.claude': { type: 'file' },
    'C:\\p\\f.md': { type: 'link', to: 'C:\\o\\f.md' },
  });
  assert.throws(() => guard('C:\\p\\.agentic-team\\board.md', ['C:\\p'], env), /symlink/);
  assert.throws(() => guard('C:\\p\\.claude\\agents\\x.md', ['C:\\p'], env), /not a folder/);
  assert.throws(() => guard('C:\\p\\f.md', ['C:\\p'], env), /symlink/);
  assert.throws(() => checkTarget('C:\\p\\.agentic-team', env), /symlinked target/);
});

test('win3: real symlinks on this system are refused (POSIX check of the same code)', { skip: process.platform === 'win32' }, () => {
  const d = tmpDir();
  fs.mkdirSync(path.join(d, 'real'));
  fs.symlinkSync(path.join(d, 'real'), path.join(d, 'link'));
  const env = { fs, path, platform: process.platform };
  assert.equal(isLink(path.join(d, 'link'), env), true);
  assert.equal(isLink(path.join(d, 'real'), env), false);
  assert.throws(() => guard(path.join(d, 'link', 'x.md'), [d], env), /symlink/);
});

test('win1: without npx-cli.js the fallback runs npx with an args array off Windows, never on win32', () => {
  const calls = [];
  const spawn = (file, args, opts) => { calls.push({ file, args, opts }); return { status: 0 }; };
  assert.equal(runSkillCommand('npx -y skills@1.10.0 add a/b -y', { cwd: '/p', execPath: '/n', npxCli: null, platform: 'linux', spawn }), 0);
  assert.deepEqual(calls[0].args, ['-y', 'skills@1.10.0', 'add', 'a/b', '-y']);
  assert.equal(calls[0].file, 'npx');
  assert.equal(calls[0].opts.shell, false);
  assert.throws(() => runSkillCommand('npx -y skills@1.10.0 add a/b -y', { cwd: 'C:\\p', execPath: 'C:\\n\\node.exe', npxCli: null, platform: 'win32', spawn }));
  for (const c of badCommands()) assert.throws(() => runSkillCommand(c, { cwd: '/p', execPath: '/n', npxCli: null, platform: 'linux', spawn }));
  assert.equal(calls.length, 1);
});

test('onPath reads PATH folders itself, with PATHEXT on win32', () => {
  const f = fakeFs({ 'C:\\bin': { type: 'dir' }, 'C:\\bin\\npx.CMD': { type: 'file' } });
  assert.equal(onPath('npx', { env: { PATH: 'C:\\x;C:\\bin', PATHEXT: '.EXE;.CMD' }, path: path.win32, fs: f, platform: 'win32' }), true);
  assert.equal(onPath('npx', { env: { PATH: 'C:\\x' }, path: path.win32, fs: f, platform: 'win32' }), false);
});

test('createExclusive never overwrites an existing file, folder or link (EEXIST, content unchanged)', () => {
  const d = tmpDir();
  const f = path.join(d, 'f.md');
  fs.writeFileSync(f, 'mine');
  assert.throws(() => createExclusive(f, { data: 'new' }), { code: 'EEXIST' });
  const src = path.join(d, 'src.md');
  fs.writeFileSync(src, 'from src');
  assert.throws(() => createExclusive(f, { src }), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(f, 'utf8'), 'mine');
  if (process.platform !== 'win32') {
    const away = path.join(d, 'away.md');
    fs.writeFileSync(away, 'away');
    fs.symlinkSync(away, path.join(d, 'link.md'));
    assert.throws(() => createExclusive(path.join(d, 'link.md'), { data: 'x' }), { code: 'EEXIST' });
    assert.equal(fs.readFileSync(away, 'utf8'), 'away');
  }
  createExclusive(path.join(d, 'new.md'), { data: 'ok' });
  assert.equal(fs.readFileSync(path.join(d, 'new.md'), 'utf8'), 'ok');
});

test('win2: superscript device names, CONIN$, CONOUT$ and forbidden characters are refused', () => {
  for (const n of ['COM\u00b9', 'lpt\u00b3.txt', 'CONIN$', 'conout$.log', 'a:b', 'a?', 'a*b', 'a<b', 'a>b', 'a|b', 'a"b']) assert.ok(badWin32Name(n), n);
  assert.throws(() => checkTarget('C:\\work\\a?b\\proj', W({})), Refusal);
  assert.doesNotThrow(() => checkTarget('C:\\work\\proj', W({})));
});

test('every create and overwrite path goes through createExclusive (source check: the race itself cannot be forced in a test)', () => {
  const inst = fs.readFileSync(path.join(ROOT, 'install.mjs'), 'utf8');
  const body = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
  const seed = body(inst, 'const seedFile', 'const makeDir');
  assert.ok(seed.includes('createExclusive(dst, { data:') && !seed.includes('writeFileSync('), 'seedFile');
  const put = body(inst, 'const putFile', 'const seedFile');
  assert.ok(put.includes('createExclusive(dst, { src })'), 'putFile new-file copy');
  assert.equal((put.match(/copyFileSync\(/g) || []).length, 0, 'putFile never copies without the helper, also for --force overwrite');
  assert.ok(put.includes('fs.unlinkSync(dst); createExclusive(dst, { src })'), 'putFile --force overwrite unlinks, then creates with O_EXCL');
  const launch = body(inst, 'const writeLauncher', 'const installAllFiles');
  assert.ok(launch.includes('fs.unlinkSync(dst);') && launch.includes('createExclusive(dst, { data: want })') && !launch.includes('writeFileSync('), 'writeLauncher unlinks, then creates with O_EXCL');
  const blk = fs.readFileSync(path.join(ROOT, 'scripts', 'claude-md-block.mjs'), 'utf8');
  const create = body(blk, 'if (current === null) {\n    // A new file', 'return p.action;');
  assert.ok(create.includes('createExclusive(file, { data: p.text })'), 'block writer create');
});

// ---- open flags on every platform (regression: Windows EINVAL in the block writer) ----
import { openFlags, sameFile, rewriteInPlace } from '../scripts/lib/fsx.mjs';

test('openFlags never yields NaN or undefined; no O_NOFOLLOW on win32; r+ for a Windows rewrite', () => {
  const posix = { O_RDWR: 2, O_WRONLY: 1, O_APPEND: 1024, O_NOFOLLOW: 256, O_TRUNC: 512 };
  const win = { O_RDWR: 2, O_WRONLY: 1, O_APPEND: 8, O_TRUNC: 512 }; // no O_NOFOLLOW, as on Windows
  assert.equal(openFlags('rewrite', posix, 'linux'), 2 | 256);
  assert.equal(openFlags('append', posix, 'darwin'), 1 | 1024 | 256);
  assert.equal(openFlags('rewrite', win, 'win32'), 'r+');
  assert.equal(openFlags('append', win, 'win32'), 1 | 8);
  assert.equal(openFlags('append', { ...win, O_NOFOLLOW: 256 }, 'win32'), 1 | 8, 'O_NOFOLLOW is never used on win32');
  assert.equal(openFlags('rewrite', { ...posix, O_NOFOLLOW: undefined }, 'linux'), 2);
  assert.throws(() => openFlags('append', { O_RDWR: 2 }, 'linux'), /invalid open flags/);
  for (const k of ['rewrite', 'append']) for (const [c, p] of [[posix, 'linux'], [win, 'win32'], [fs.constants, process.platform]]) {
    const f = openFlags(k, c, p);
    assert.ok(f === 'r+' || Number.isInteger(f), `${k} on ${p}: ${f}`);
  }
});

test('no open call in the product code builds flags by hand (all go through openFlags or a string flag)', () => {
  for (const f of ['install.mjs', 'scripts/claude-md-block.mjs', 'scripts/lib/paths.mjs', 'scripts/lib/npx.mjs']) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.equal(/O_TRUNC|O_NOFOLLOW \|\| 0|openSync\([^)]*constants\./.test(t), false, f);
  }
});

test('sameFile compares dev and ino, and falls back to the file check when ino is 0', () => {
  const st = (ino, dev, file = true) => ({ ino, dev, isFile: () => file });
  assert.equal(sameFile(st(5, 1), st(5, 1)), true);
  assert.equal(sameFile(st(5, 1), st(6, 1)), false);
  assert.equal(sameFile(st(5, 1), st(5, 2)), false);
  assert.equal(sameFile(st(0, 0), st(9, 1)), true);
  assert.equal(sameFile(st(5, 1, false), st(5, 1)), false);
});

test('rewriteInPlace rewrites an existing file, keeps its mode, and refuses a link or a missing file', () => {
  const d = tmpDir();
  const f = path.join(d, 'f.md');
  fs.writeFileSync(f, 'old content that is longer\n');
  if (process.platform !== 'win32') fs.chmodSync(f, 0o640);
  rewriteInPlace(f, 'new\n');
  assert.equal(fs.readFileSync(f, 'utf8'), 'new\n');
  if (process.platform !== 'win32') assert.equal(fs.statSync(f).mode & 0o777, 0o640);
  assert.throws(() => rewriteInPlace(path.join(d, 'missing.md'), 'x'), { code: 'ENOENT' });
  if (process.platform !== 'win32') {
    fs.symlinkSync(f, path.join(d, 'link.md'));
    assert.throws(() => rewriteInPlace(path.join(d, 'link.md'), 'x'), /not a regular file/);
    assert.equal(fs.readFileSync(f, 'utf8'), 'new\n');
  }
});

test('rewriteInPlace on simulated win32 opens with r+ and never passes numeric O_TRUNC', () => {
  const d = tmpDir();
  const f = path.join(d, 'f.md');
  fs.writeFileSync(f, 'old\n');
  const seen = [];
  const spy = { ...fs, constants: { ...fs.constants, O_NOFOLLOW: undefined }, openSync: (p, flags) => { seen.push(flags); return fs.openSync(p, flags); } };
  rewriteInPlace(f, 'win\n', spy, 'win32');
  assert.deepEqual(seen, ['r+']);
  assert.equal(fs.readFileSync(f, 'utf8'), 'win\n');
});

test('rewriteInPlace refuses when the opened file is not the file lstat saw (swap between check and open)', () => {
  const d = tmpDir();
  const f = path.join(d, 'f.md');
  fs.writeFileSync(f, 'keep\n');
  const real = fs.lstatSync(f);
  const spy = { ...fs, fstatSync: () => ({ ino: real.ino + 1, dev: real.dev, isFile: () => true }) };
  assert.throws(() => rewriteInPlace(f, 'x', spy), /changed while it was being opened/);
  assert.equal(fs.readFileSync(f, 'utf8'), 'keep\n');
});

test('pathKey treats NFC and NFD names as the same on darwin and win32, not on linux', () => {
  const nfc = '/p/café';
  const nfd = '/p/café';
  for (const platform of ['darwin', 'win32']) {
    const env = { path: path.posix, platform };
    assert.equal(pathKey(nfc, env), pathKey(nfd, env), platform);
  }
  assert.notEqual(pathKey(nfc, { path: path.posix, platform: 'linux' }), pathKey(nfd, { path: path.posix, platform: 'linux' }));
});

test('Windows 8.3 short names: a short-name folder is not a link, a junction or link next to it still is', () => {
  const env = { path: path.win32, platform: 'win32', fs: fakeFs({
    'C:\\Home': { type: 'dir' },
    'C:\\Home\\runneradmin': { type: 'dir' },
    'C:\\Home\\RUNNER~1': { type: 'short', to: 'C:\\Home\\runneradmin' },
    'C:\\Home\\runneradmin\\Temp': { type: 'dir' },
    'C:\\Home\\J': { type: 'junction', to: 'C:\\Home\\runneradmin' },
    'C:\\Home\\L': { type: 'link', to: 'C:\\Home\\runneradmin' },
  }) };
  assert.equal(isLink('C:\\Home\\RUNNER~1', env), false);
  assert.equal(isLink('C:\\Home\\RUNNER~1\\Temp', env), false);
  assert.doesNotThrow(() => guard('C:\\Home\\RUNNER~1\\Temp\\x\\board.md', [], env));
  assert.equal(isLink('C:\\Home\\J', env), true, 'a junction to a sibling is still a link');
  assert.equal(isLink('C:\\Home\\L', env), true);
  assert.throws(() => guard('C:\\Home\\J\\Temp\\board.md', [], env), /symlink/);
});
