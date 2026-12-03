// Optional memory mode (--memory): installer, resolver, path refusals, board-append.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { main } from '../install.mjs';
import { checkMemoryDir, resolveStateDir, parseMemoryJson, memoryJson, frontmatter } from '../scripts/lib/memory.mjs';
import { ROOT, tmpDir, fakeFs } from './helpers.mjs';

const symlinkOk = (() => { try { const d = tmpDir(); fs.symlinkSync(d, path.join(d, 'l')); return true; } catch { return false; } })();
const real = (p) => fs.realpathSync(p);

async function run(args, over = {}) {
  const outLines = [];
  const errLines = [];
  const io = {
    out: (s) => outLines.push(s), err: (s) => errLines.push(s), env: {}, platform: process.platform,
    homedir: real(tmpDir('agentic-home-')), spawn: () => { throw new Error('runner must not be called'); },
    execPath: process.execPath, stdin: Readable.from([]), nodeVersion: '22.20.0', src: ROOT, today: '2026-12-02', ...over,
  };
  let code;
  try { code = await main(args, io); } catch (e) { if (typeof e.code === 'number') code = e.code; else throw e; }
  return { code, out: outLines.join('\n'), err: errLines.join('\n') };
}
function setup() {
  const base = real(tmpDir('agentic-mem-'));
  const proj = path.join(base, 'my project');
  const vault = path.join(base, 'My Vault');
  fs.mkdirSync(proj);
  fs.mkdirSync(vault);
  return { base, proj, vault, mem: path.join(vault, 'Agentic team') };
}
const FM = (t) => { const m = t.match(/^---\n([\s\S]*?)\n---\n/); return m ? m[1] : null; };

test('install --memory: memory.json exact, state files in the memory folder with properties, none in .agentic-team', async () => {
  const { proj, mem } = setup();
  const r = await run(['manager', 'qa-engineer', '--no-skills', '--target', proj, '--memory', mem]);
  assert.equal(r.code, 0, r.err);
  const team = path.join(proj, '.agentic-team');
  assert.equal(fs.readFileSync(path.join(team, 'memory.json'), 'utf8'), `{"version":1,"memoryDir":${JSON.stringify(mem)}}\n`);
  for (const f of ['board.md', 'decisions.md', 'lessons/manager.md', 'lessons/qa-engineer.md']) {
    const t = fs.readFileSync(path.join(mem, f), 'utf8');
    const fm = FM(t);
    assert.ok(fm, `${f} starts with properties`);
    assert.match(fm, /^type: (board|decisions|lessons)$/m);
    assert.match(fm, /^created: 2026-12-02$/m);
    assert.match(fm, /^tags:\n {2}- agentic-team\n/m);
    assert.ok(fm.split('\n').every((l) => /^[a-z]+:( .+)?$/.test(l) || /^ {2}- \S+$/.test(l)), `${f}: simple key: value lines`);
  }
  assert.match(FM(fs.readFileSync(path.join(mem, 'lessons/qa-engineer.md'), 'utf8')), /^role: qa-engineer$/m);
  assert.ok(fs.statSync(path.join(mem, 'briefs')).isDirectory() && fs.statSync(path.join(mem, 'plans')).isDirectory());
  for (const f of ['board.md', 'decisions.md', 'lessons', 'briefs', 'plans']) assert.equal(fs.existsSync(path.join(team, f)), false, `no ${f} in .agentic-team`);
  assert.ok(fs.existsSync(path.join(team, 'shared', 'agent-rules.md')) && fs.existsSync(path.join(team, 'bin', 'board-append.mjs')));
  assert.match(r.out, /Team memory \(board, decisions, lessons, briefs, plans\): /);
  assert.match(r.out, /not moved/);
});

test('install --memory: a re-run changes nothing; existing notes are kept even with --force', async () => {
  const { proj, mem } = setup();
  fs.mkdirSync(mem);
  fs.mkdirSync(path.join(mem, 'lessons'));
  fs.writeFileSync(path.join(mem, 'board.md'), 'my own board\n');
  fs.writeFileSync(path.join(mem, 'lessons', 'manager.md'), 'my lessons\n');
  let r = await run(['manager', '--no-skills', '--target', proj, '--memory', mem]);
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.readFileSync(path.join(mem, 'board.md'), 'utf8'), 'my own board\n');
  assert.match(r.out, /kept/);
  r = await run(['manager', '--no-skills', '--force', '--target', proj, '--memory', mem]);
  assert.equal(r.code, 0, r.err);
  assert.equal(fs.readFileSync(path.join(mem, 'board.md'), 'utf8'), 'my own board\n');
  assert.equal(fs.readFileSync(path.join(mem, 'lessons', 'manager.md'), 'utf8'), 'my lessons\n');
  r = await run(['manager', '--no-skills', '--target', proj]);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.out, /created/);
  assert.equal(fs.existsSync(path.join(proj, '.agentic-team', 'board.md')), false, 'a re-run without --memory still uses memory.json');
});

test('install --memory: a different folder is refused without --force and switches with it', async () => {
  const { proj, mem, vault } = setup();
  assert.equal((await run(['manager', '--no-skills', '--target', proj, '--memory', mem])).code, 0);
  const other = path.join(vault, 'Other');
  let r = await run(['manager', '--no-skills', '--target', proj, '--memory', other]);
  assert.equal(r.code, 1);
  assert.match(r.err, /already points to/);
  assert.equal(fs.existsSync(other), false);
  r = await run(['manager', '--no-skills', '--force', '--target', proj, '--memory', other]);
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(fs.readFileSync(path.join(proj, '.agentic-team', 'memory.json'), 'utf8')).memoryDir, other);
});

test('install --memory --dry-run names memory.json and the memory folder and writes nothing', async () => {
  const { proj, mem } = setup();
  const r = await run(['manager', '--no-skills', '--dry-run', '--target', proj, '--memory', mem]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /would write .*memory\.json \(memory folder /);
  assert.match(r.out, /would create .*board\.md/);
  assert.equal(fs.existsSync(mem), false);
  assert.equal(fs.existsSync(path.join(proj, '.agentic-team')), false);
});

test('without --memory the state files are byte-identical to the templates and there is no memory.json', async () => {
  const { proj } = setup();
  assert.equal((await run(['manager', '--no-skills', '--target', proj])).code, 0);
  const team = path.join(proj, '.agentic-team');
  assert.equal(fs.readFileSync(path.join(team, 'board.md'), 'utf8'), fs.readFileSync(path.join(ROOT, 'shared', 'board-template.md'), 'utf8'));
  assert.equal(fs.readFileSync(path.join(team, 'decisions.md'), 'utf8'), fs.readFileSync(path.join(ROOT, 'shared', 'decisions-template.md'), 'utf8'));
  assert.equal(fs.readFileSync(path.join(team, 'lessons', 'manager.md'), 'utf8'), fs.readFileSync(path.join(ROOT, 'templates', 'agent', 'lessons.md'), 'utf8').split('ROLE-NAME').join('manager'));
  assert.equal(fs.existsSync(path.join(team, 'memory.json')), false);
});

test('install --memory works with --global and with --state-only', async () => {
  let s = setup();
  let r = await run(['manager', '--no-skills', '--global', '--target', s.proj, '--memory', s.mem]);
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.existsSync(path.join(s.mem, 'board.md')));
  s = setup();
  r = await run(['--all', '--state-only', '--target', s.proj, '--memory', s.mem]);
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.existsSync(path.join(s.mem, 'lessons', 'prompt-engineer.md')));
  assert.ok(fs.existsSync(path.join(s.proj, '.agentic-team', 'prompts')), 'prompts/ stays in .agentic-team');
});

test('installer refuses forbidden memory folders and changes nothing', async () => {
  const { base, proj, vault } = setup();
  const home = real(tmpDir('agentic-home-'));
  const cases = [
    [path.parse(base).root, /root/],
    [home, /home folder/],
    [proj, /project folder/],
    [path.join(proj, '.agentic-team'), /\.agentic-team/],
    [path.join(proj, '.agentic-team', 'mem'), /\.agentic-team/],
    [path.join(ROOT, 'mem'), /repo or plugin/],
    [path.join(vault, '.obsidian', 'mem'), /\.obsidian/],
    [path.join(vault, 'missing', 'mem'), /parent of the memory folder does not exist/],
  ];
  fs.writeFileSync(path.join(vault, 'afile'), 'x');
  cases.push([path.join(vault, 'afile'), /exists but is not a folder/]);
  for (const [dir, re] of cases) {
    const r = await run(['manager', '--no-skills', '--target', proj, '--memory', dir], { homedir: home });
    assert.equal(r.code, 1, dir);
    assert.match(r.err, re, dir);
    assert.equal(fs.existsSync(path.join(proj, '.agentic-team')), false, `nothing written for ${dir}`);
  }
});

test('installer refuses a symlinked memory folder and one under a symlink', { skip: !symlinkOk && 'symlinks cannot be created here' }, async () => {
  const { proj, vault, base } = setup();
  const realDir = path.join(base, 'real');
  fs.mkdirSync(realDir);
  fs.symlinkSync(realDir, path.join(vault, 'link'));
  for (const dir of [path.join(vault, 'link'), path.join(vault, 'link', 'mem')]) {
    const r = await run(['manager', '--no-skills', '--target', proj, '--memory', dir]);
    assert.equal(r.code, 1, dir);
    assert.match(r.err, /symlink/);
  }
  assert.deepEqual(fs.readdirSync(realDir), []);
});

test('checkMemoryDir on simulated Windows: drive root, reserved names, trailing dot or space, junctions, spaces are fine', () => {
  const env = { path: path.win32, platform: 'win32', fs: fakeFs({
    'C:\\': { type: 'dir' }, 'C:\\Home': { type: 'dir' }, 'C:\\Home\\me': { type: 'dir' },
    'C:\\Home\\me\\My Vault': { type: 'dir' }, 'C:\\Home\\me\\proj': { type: 'dir' },
    'C:\\Home\\me\\J': { type: 'junction', to: 'C:\\Elsewhere' }, 'C:\\Elsewhere': { type: 'dir' },
  }) };
  const ctx = { project: 'C:\\Home\\me\\proj', teamDir: 'C:\\Home\\me\\proj\\.agentic-team', srcDirs: ['C:\\repo'], homedir: 'C:\\Home\\me' };
  assert.equal(checkMemoryDir('C:\\Home\\me\\My Vault\\Agentic team', ctx, env), 'C:\\Home\\me\\My Vault\\Agentic team');
  assert.equal(checkMemoryDir('C:/Home/me/My Vault/Agentic team', ctx, env), 'C:\\Home\\me\\My Vault\\Agentic team');
  assert.throws(() => checkMemoryDir('C:\\', ctx, env), /drive root/);
  assert.throws(() => checkMemoryDir('c:\\home\\ME', ctx, env), /home folder/);
  assert.throws(() => checkMemoryDir('C:\\Home\\me\\PROJ', ctx, env), /project folder/);
  assert.throws(() => checkMemoryDir('C:\\Home\\me\\My Vault\\con', ctx, env), /reserved name/);
  assert.throws(() => checkMemoryDir('C:\\Home\\me\\My Vault\\notes.', ctx, env), /dot or a space/);
  assert.throws(() => checkMemoryDir('C:\\Home\\me\\My Vault\\notes ', ctx, env), /dot or a space/);
  assert.throws(() => checkMemoryDir('C:\\Home\\me\\My Vault\\.Obsidian\\x', ctx, env), /\.obsidian/);
  assert.throws(() => checkMemoryDir('C:\\Home\\me\\J', ctx, env), /symlink/);
  assert.throws(() => checkMemoryDir('C:\\Home\\me\\J\\mem', ctx, env), /symlink/);
  assert.throws(() => checkMemoryDir('C:\\repo\\mem', ctx, env), /repo or plugin/);
  assert.throws(() => checkMemoryDir('C:\\Home\\me\\Nope\\mem', ctx, env), /parent/);
});

test('checkMemoryDir on simulated macOS: the home folder in NFD and NFC, and in another case, is the same folder', () => {
  const nfc = '/Homes/caf\u00e9';
  const nfd = '/Homes/cafe\u0301';
  const env = { path: path.posix, platform: 'darwin', fs: fakeFs({ '/': { type: 'dir' }, '/Homes': { type: 'dir' }, [nfd]: { type: 'dir' } }, path.posix) };
  const ctx = { project: '/p', teamDir: '/p/.agentic-team', srcDirs: [], homedir: nfd };
  assert.throws(() => checkMemoryDir(nfc, ctx, env), /home folder/);
  assert.throws(() => checkMemoryDir('/HOMES/CAFE\u0301', ctx, env), /home folder/);
});

test('resolveStateDir: no config, valid config, broken JSON, wrong shape, relative, missing, a file, a link, a junction', () => {
  const W = (entries, files) => {
    const f = fakeFs(entries);
    f.readFileSync = (p) => { const k = Object.keys(files).find((x) => x.toLowerCase() === p.toLowerCase()); if (k === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files[k]; };
    return { fs: f, path: path.win32, platform: 'win32' };
  };
  const base = { 'C:\\p': { type: 'dir' }, 'C:\\p\\.agentic-team': { type: 'dir' }, 'C:\\v': { type: 'dir' }, 'C:\\v\\m': { type: 'dir' }, 'C:\\v\\f': { type: 'file' }, 'C:\\v\\J': { type: 'junction', to: 'C:\\x' }, 'C:\\x': { type: 'dir' }, 'C:\\v\\L': { type: 'link', to: 'C:\\x' } };
  const J = 'C:\\p\\.agentic-team\\memory.json';
  const mj = (d) => memoryJson(d);
  assert.deepEqual(resolveStateDir('C:\\p\\.agentic-team', W(base, {})), { dir: 'C:\\p\\.agentic-team', memory: false });
  assert.deepEqual(resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: mj('C:\\v\\m') })), { dir: 'C:\\v\\m', memory: true });
  assert.throws(() => resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: '{nope' })), /not valid JSON/);
  assert.throws(() => resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: '{"version":1,"memoryDir":"C:\\\\v\\\\m","x":1}' })), /must be exactly/);
  assert.throws(() => resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: mj('v\\m') })), /absolute/);
  assert.throws(() => resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: mj('C:\\v\\gone') })), /does not exist/);
  assert.throws(() => resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: mj('C:\\v\\f') })), /not a folder/);
  assert.throws(() => resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: mj('C:\\v\\L') })), /link/);
  assert.throws(() => resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: mj('C:\\v\\J') })), /link/);
  assert.throws(() => resolveStateDir('C:\\p\\.agentic-team', W(base, { [J]: mj('C:\\v\\.obsidian') })), /\.obsidian/);
  assert.throws(() => parseMemoryJson('[]', 'm.json'), /must be exactly/);
});

test('frontmatter writes simple key: value lines and a tag list', () => {
  assert.equal(frontmatter({ type: 'lessons', role: 'qa-engineer', created: '2026-12-02', tags: ['agentic-team', 'lessons'] }),
    '---\ntype: lessons\nrole: qa-engineer\ncreated: 2026-12-02\ntags:\n  - agentic-team\n  - lessons\n---\n');
});

// ---- board-append in memory mode -------------------------------------------------
async function installed() {
  const s = setup();
  const r = await run(['manager', 'qa-engineer', '--no-skills', '--target', s.proj, '--memory', s.mem]);
  assert.equal(r.code, 0, r.err);
  return { ...s, team: path.join(s.proj, '.agentic-team') };
}
const append = (team, args, input) => spawnSync(process.execPath, [path.join(team, 'bin', 'board-append.mjs'), ...args], { input, encoding: 'utf8', cwd: path.dirname(team) });

test('board-append in memory mode: rows and lessons land in the memory folder; an id with a brief becomes [[<folder>/briefs/<id>]]', async () => {
  const { team, mem } = await installed();
  const before = fs.readFileSync(path.join(mem, 'board.md'), 'utf8');
  let r = append(team, ['board', 'T1', 'qa-engineer', 'done', '2026-12-02'], 'plain id\n');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^appended to .+: \| T1 \|/);
  fs.writeFileSync(path.join(mem, 'briefs', 'T2.md'), '# Brief\n');
  r = append(team, ['board', 'T2', 'qa-engineer', 'ready', '2026-12-02'], 'linked id\n');
  assert.equal(r.status, 0, r.stderr);
  const after = fs.readFileSync(path.join(mem, 'board.md'), 'utf8');
  assert.ok(after.startsWith(before), 'frontmatter and old content untouched');
  assert.equal(after.slice(before.length), '| T1 | qa-engineer | done | plain id | 2026-12-02 |\n| [[Agentic team/briefs/T2]] | qa-engineer | ready | linked id | 2026-12-02 |\n');
  assert.equal(after.split('\n').filter((l) => l.startsWith('| [[')).every((l) => l.split('|').length === 7), true, '5 cells, no alias pipe');
  r = append(team, ['lesson', 'qa-engineer', '2026-12-02'], 'check exit codes (why: missed)\n');
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(mem, 'lessons', 'qa-engineer.md'), 'utf8'), /\n- 2026-12-02: check exit codes \(why: missed\)\n$/);
  assert.equal(fs.existsSync(path.join(team, 'board.md')), false);
});

test('memory mode: two memory folder names give links that include the folder name; non-memory mode keeps the plain id', async () => {
  const s = setup();
  const link = {};
  for (const name of ['Agentic-team', 'Agentic-team-B']) {
    const proj = path.join(s.base, `proj-${name}`);
    fs.mkdirSync(proj);
    const mem = path.join(s.vault, name);
    const r = await run(['manager', 'qa-engineer', '--no-skills', '--target', proj, '--memory', mem]);
    assert.equal(r.code, 0, r.err);
    fs.writeFileSync(path.join(mem, 'briefs', 'T1.md'), '# Brief\n');
    const a = append(path.join(proj, '.agentic-team'), ['board', 'T1', 'qa-engineer', 'done', '2026-12-02'], 'x\n');
    assert.equal(a.status, 0, a.stderr);
    link[name] = fs.readFileSync(path.join(mem, 'board.md'), 'utf8').split('\n').find((l) => l.includes('T1'));
  }
  assert.match(link['Agentic-team'], /^\| \[\[Agentic-team\/briefs\/T1\]\] \|/);
  assert.match(link['Agentic-team-B'], /^\| \[\[Agentic-team-B\/briefs\/T1\]\] \|/);
  // no memory mode: a brief exists, the id stays plain
  const plain = path.join(s.base, 'plain');
  fs.mkdirSync(plain);
  const r = await run(['manager', 'qa-engineer', '--no-skills', '--target', plain]);
  assert.equal(r.code, 0, r.err);
  fs.writeFileSync(path.join(plain, '.agentic-team', 'briefs', 'T1.md'), '# Brief\n');
  const a = append(path.join(plain, '.agentic-team'), ['board', 'T1', 'qa-engineer', 'done', '2026-12-02'], 'x\n');
  assert.equal(a.status, 0, a.stderr);
  assert.match(fs.readFileSync(path.join(plain, '.agentic-team', 'board.md'), 'utf8'), /\n\| T1 \| qa-engineer \| done \| x \|/);
});

test('memory mode: manager, agent-rules and board template tell agents to qualify links with the folder name; plain mode text unchanged', () => {
  const mgr = fs.readFileSync(path.join(ROOT, 'agents/manager/agent.md'), 'utf8');
  const rules = fs.readFileSync(path.join(ROOT, 'shared/agent-rules.md'), 'utf8');
  const board = fs.readFileSync(path.join(ROOT, 'shared/board-template.md'), 'utf8');
  assert.ok(mgr.includes('[[<folder>/briefs/T3]]') && rules.includes('[[<folder>/briefs/T3]]') && board.includes('[[<folder>/briefs/<id>]]'));
  assert.ok(!mgr.includes('[[briefs/T3]]') && !rules.includes('`[[briefs/T3]]`, with'));
  assert.ok(mgr.includes('without memory mode') === false && board.includes('without memory mode the id stays plain'));
});

test('board-append refuses a broken memory.json, a missing memory folder, and a lessons file that links outside', async () => {
  const { team, mem, base } = await installed();
  const mj = path.join(team, 'memory.json');
  const good = fs.readFileSync(mj, 'utf8');
  fs.writeFileSync(mj, '{oops');
  let r = append(team, ['board', 'T1', 'x', 'done', '2026-12-02'], 'text\n');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not valid JSON/);
  assert.equal(fs.existsSync(path.join(team, 'board.md')), false, 'no fallback to .agentic-team');
  fs.writeFileSync(mj, memoryJson(path.join(base, 'gone')));
  r = append(team, ['board', 'T1', 'x', 'done', '2026-12-02'], 'text\n');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /does not exist/);
  fs.writeFileSync(mj, good);
  if (symlinkOk) {
    const outside = path.join(base, 'outside.md');
    fs.writeFileSync(outside, 'outside\n');
    fs.rmSync(path.join(mem, 'lessons', 'qa-engineer.md'));
    fs.symlinkSync(outside, path.join(mem, 'lessons', 'qa-engineer.md'));
    r = append(team, ['lesson', 'qa-engineer', '2026-12-02'], 'x\n');
    assert.equal(r.status, 1);
    assert.equal(fs.readFileSync(outside, 'utf8'), 'outside\n');
  }
});

test('board-append without memory.json prints the same line as before', async () => {
  const { proj } = setup();
  assert.equal((await run(['manager', '--no-skills', '--target', proj])).code, 0);
  const r = append(path.join(proj, '.agentic-team'), ['board', 'T1', 'x', 'done', '2026-12-02'], 'text\n');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'appended: | T1 | x | done | text | 2026-12-02 |\n');
});

test('installer refuses the vault root, a memory folder that contains the project, and one inside the project', async () => {
  const { base, proj, vault } = setup();
  fs.mkdirSync(path.join(vault, '.obsidian'));
  let r = await run(['manager', '--no-skills', '--target', proj, '--memory', vault]);
  assert.equal(r.code, 1);
  assert.match(r.err, /vault root/);
  const outer = path.join(base, 'outer');
  const inner = path.join(outer, 'proj');
  fs.mkdirSync(inner, { recursive: true });
  r = await run(['manager', '--no-skills', '--target', inner, '--memory', outer]);
  assert.equal(r.code, 1);
  assert.match(r.err, /contains the project folder/);
  r = await run(['manager', '--no-skills', '--target', proj, '--memory', path.join(proj, 'notes')]);
  assert.equal(r.code, 1);
  assert.match(r.err, /inside the project folder/);
  assert.equal(fs.existsSync(path.join(proj, '.agentic-team')), false);
});

test('a memory.json that is a folder: the installer refuses cleanly and board-append refuses without falling back', async () => {
  const { proj, mem } = setup();
  assert.equal((await run(['manager', '--no-skills', '--target', proj, '--memory', mem])).code, 0);
  const team = path.join(proj, '.agentic-team');
  fs.rmSync(path.join(team, 'memory.json'));
  fs.mkdirSync(path.join(team, 'memory.json'));
  const r = await run(['manager', '--no-skills', '--target', proj]);
  assert.equal(r.code, 1);
  assert.match(r.err, /memory\.json is not a regular file/);
  assert.doesNotMatch(r.err, /EISDIR/);
  const a = append(team, ['board', 'T1', 'x', 'done', '2026-12-02'], 'text\n');
  assert.equal(a.status, 1);
  assert.match(a.stderr, /it is a folder/);
  assert.equal(fs.existsSync(path.join(team, 'board.md')), false, 'no fallback to .agentic-team');
});

test('board-append refuses a memoryDir with an .Obsidian component', async () => {
  const { team, base } = await installed();
  const ob = path.join(base, 'v', '.Obsidian', 'x');
  fs.mkdirSync(ob, { recursive: true });
  fs.writeFileSync(path.join(team, 'memory.json'), memoryJson(ob));
  const r = append(team, ['board', 'T1', 'x', 'done', '2026-12-02'], 'text\n');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\.obsidian folder/);
});

test('insideOrRefuse: a file reached through a symlinked folder that leaves the state folder is refused', { skip: !symlinkOk && 'symlinks cannot be created here' }, async () => {
  const { insideOrRefuse } = await import('../scripts/board-append.mjs');
  const base = real(tmpDir('agentic-inside-'));
  const root = path.join(base, 'root');
  const away = path.join(base, 'away');
  fs.mkdirSync(root);
  fs.mkdirSync(away);
  fs.writeFileSync(path.join(away, 'f.md'), 'x');
  fs.symlinkSync(away, path.join(root, 'sub'));
  assert.throws(() => insideOrRefuse(root, path.join(root, 'sub', 'f.md')), /outside the state folder/);
  fs.mkdirSync(path.join(root, 'ok'));
  fs.writeFileSync(path.join(root, 'ok', 'f.md'), 'x');
  assert.doesNotThrow(() => insideOrRefuse(root, path.join(root, 'ok', 'f.md')));
});

test('checkMemoryDir accepts a memory folder under a Windows 8.3 short-name folder (simulated)', () => {
  const env = { path: path.win32, platform: 'win32', fs: fakeFs({
    'C:\\': { type: 'dir' }, 'C:\\Home': { type: 'dir' }, 'C:\\Home\\runneradmin': { type: 'dir' },
    'C:\\Home\\RUNNER~1': { type: 'short', to: 'C:\\Home\\runneradmin' },
    'C:\\Home\\runneradmin\\Temp': { type: 'dir' }, 'C:\\Home\\runneradmin\\Temp\\vault': { type: 'dir' },
  }) };
  const ctx = { project: 'C:\\Home\\RUNNER~1\\Temp\\proj', teamDir: 'C:\\Home\\RUNNER~1\\Temp\\proj\\.agentic-team', srcDirs: ['C:\\repo'], homedir: 'C:\\Home\\other' };
  assert.equal(checkMemoryDir('C:\\Home\\RUNNER~1\\Temp\\vault\\Agentic-team', ctx, env), 'C:\\Home\\RUNNER~1\\Temp\\vault\\Agentic-team');
});

test('win32: a real junction in the memory folder path is refused, with the file-id hint', { skip: process.platform !== 'win32' && 'junctions exist only on Windows' }, async () => {
  const { proj, vault, base } = setup();
  const target = path.join(base, 'elsewhere');
  fs.mkdirSync(target);
  fs.symlinkSync(target, path.join(vault, 'J'), 'junction');
  for (const dir of [path.join(vault, 'J'), path.join(vault, 'J', 'mem')]) {
    const r = await run(['manager', '--no-skills', '--target', proj, '--memory', dir]);
    assert.equal(r.code, 1, dir);
    assert.match(r.err, /symlink/);
    assert.match(r.err, /or the file system has no stable file ids/);
  }
  assert.deepEqual(fs.readdirSync(target), []);
});

test('.agentic-team/tmp/ is created in both modes and stays in .agentic-team with --memory', async () => {
  const a = setup();
  assert.equal((await run(['qa-engineer', '--no-skills', '--target', a.proj])).code, 0);
  assert.ok(fs.statSync(path.join(a.proj, '.agentic-team', 'tmp')).isDirectory());
  const b = setup();
  assert.equal((await run(['qa-engineer', '--no-skills', '--target', b.proj, '--memory', b.mem])).code, 0);
  assert.ok(fs.statSync(path.join(b.proj, '.agentic-team', 'tmp')).isDirectory());
  assert.equal(fs.existsSync(path.join(b.mem, 'tmp')), false);
});

test('install --memory warns (exit 0) when a same-named team memory folder exists elsewhere in the vault; dry-run too; silent otherwise', async () => {
  const { proj, vault } = setup();
  fs.mkdirSync(path.join(vault, '.obsidian'));
  const other = path.join(vault, 'A', 'Agentic-team');
  fs.mkdirSync(path.join(other, 'briefs'), { recursive: true });
  fs.mkdirSync(path.join(vault, 'B'));
  const mem = path.join(vault, 'B', 'Agentic-team');
  const dry = await run(['manager', '--no-skills', '--dry-run', '--target', proj, '--memory', mem]);
  assert.equal(dry.code, 0, dry.err);
  assert.match(dry.out, /warning: another team memory folder named "Agentic-team"/);
  assert.ok(dry.out.includes(other) && dry.out.includes(mem));
  assert.equal(fs.existsSync(mem), false);
  const r = await run(['manager', '--no-skills', '--target', proj, '--memory', mem]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /use a different folder name per project/);
  // a same-named folder that is not a team memory folder, and a different name, stay silent
  const { proj: p2, vault: v2 } = setup();
  fs.mkdirSync(path.join(v2, '.obsidian'));
  fs.mkdirSync(path.join(v2, 'A', 'Agentic-team'), { recursive: true });
  fs.mkdirSync(path.join(v2, 'C', 'Other-team', 'briefs'), { recursive: true });
  fs.mkdirSync(path.join(v2, 'B'));
  const q = await run(['manager', '--no-skills', '--target', p2, '--memory', path.join(v2, 'B', 'Agentic-team')]);
  assert.equal(q.code, 0, q.err);
  assert.doesNotMatch(q.out, /warning: another team memory/);
});
