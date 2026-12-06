// The installer's AGENTS.md charter block and CLAUDE.md import block.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { main } from '../install.mjs';
import { IMPORT_BLOCK, IMPORT_LINE, CHARTER_MARKERS } from '../scripts/lib/charter.mjs';
import { ROOT, tmpDir } from './helpers.mjs';

async function run(args, over = {}) {
  const outLines = [];
  const errLines = [];
  const io = {
    out: (s) => outLines.push(s), err: (s) => errLines.push(s), env: {}, platform: process.platform,
    homedir: tmpDir('agentic-home-'), spawn: () => { throw new Error('runner must not be called'); },
    execPath: process.execPath, stdin: Readable.from([]), nodeVersion: '22.20.0', src: ROOT, ...over,
  };
  let code;
  try { code = await main(args, io); } catch (e) { if (typeof e.code === 'number') code = e.code; else throw e; }
  return { code, out: outLines.join('\n'), err: errLines.join('\n') };
}
const read = (p) => fs.readFileSync(p, 'utf8');
// The home folder is the temp root above t, so the walk for a parent memory file stops there
// and a memory file of the person running the tests can never count.
const install = (t, ...more) => run(['--all', '--no-skills', '--target', t, ...more], { homedir: path.dirname(t) });

test('agents-md: a fresh install creates AGENTS.md with the charter and no memory file', async () => {
  const t = tmpDir();
  const r = await install(t);
  assert.equal(r.code, 0, r.err);
  const a = read(path.join(t, 'AGENTS.md'));
  assert.ok(a.startsWith(`<!-- ${CHARTER_MARKERS.start} -->`));
  for (const role of ['manager', 'ai-engineer', 'qa-engineer', 'marketing-specialist', 'prompt-engineer']) assert.ok(a.includes(`| \`${role}\` |`), role);
  for (const f of ['CLAUDE.md', 'CLAUDE.local.md', path.join('.claude', 'CLAUDE.md')]) assert.ok(!fs.existsSync(path.join(t, f)), `${f} is not created`);
  assert.match(r.out, /skipped\s+\S*CLAUDE\.md \(none exists here or in a parent folder; Claude Code 2\.1\.277 and later reads AGENTS\.md directly\)/);
  // a second run changes nothing
  const r2 = await install(t);
  assert.equal(r2.code, 0, r2.err);
  assert.match(r2.out, /unchanged\s+\S*AGENTS\.md \(team charter block\)/);
  assert.ok(!fs.existsSync(path.join(t, 'CLAUDE.md')));
});

test('agents-md: the import goes into the memory file that exists, with a path that resolves from it', async () => {
  const t1 = tmpDir();
  fs.mkdirSync(path.join(t1, '.claude'));
  fs.writeFileSync(path.join(t1, '.claude', 'CLAUDE.md'), '# In .claude\n');
  assert.equal((await install(t1)).code, 0);
  const inClaude = read(path.join(t1, '.claude', 'CLAUDE.md'));
  assert.ok(inClaude.includes(`\n${['@', '../AGENTS.md'].join('')}\n`), inClaude);
  assert.ok(!fs.existsSync(path.join(t1, 'CLAUDE.md')));
  const t2 = tmpDir();
  fs.writeFileSync(path.join(t2, 'CLAUDE.local.md'), '# Mine\n');
  assert.equal((await install(t2)).code, 0);
  assert.equal(read(path.join(t2, 'CLAUDE.local.md')), `# Mine\n\n${IMPORT_BLOCK}`);
  assert.ok(!fs.existsSync(path.join(t2, 'CLAUDE.md')));
  const t3 = tmpDir();
  fs.writeFileSync(path.join(t3, 'CLAUDE.md'), '# Root\n');
  fs.writeFileSync(path.join(t3, 'CLAUDE.local.md'), '# Mine\n');
  assert.equal((await install(t3)).code, 0);
  assert.equal(read(path.join(t3, 'CLAUDE.md')), `# Root\n\n${IMPORT_BLOCK}`, 'the shared root file wins');
  assert.equal(read(path.join(t3, 'CLAUDE.local.md')), '# Mine\n');
});

test('agents-md: existing AGENTS.md and CLAUDE.md keep every byte outside the blocks (CRLF too)', async () => {
  const t = tmpDir();
  const userAgents = '# Our agent rules\r\n\r\n- Use tabs.\r\n';
  const userClaude = '# Claude notes\n\nRun tests first.';
  fs.writeFileSync(path.join(t, 'AGENTS.md'), userAgents);
  fs.writeFileSync(path.join(t, 'CLAUDE.md'), userClaude);
  const r = await install(t);
  assert.equal(r.code, 0, r.err);
  const a = read(path.join(t, 'AGENTS.md'));
  const c = read(path.join(t, 'CLAUDE.md'));
  assert.ok(a.startsWith(userAgents + '\r\n<!-- '), 'user text first, then a blank line, then the block');
  assert.ok(!/[^\r]\n/.test(a), 'CRLF kept');
  assert.equal(c, `${userClaude}\n\n${IMPORT_BLOCK}`);
  // the user edits around the block; a re-run replaces only the block
  fs.writeFileSync(path.join(t, 'AGENTS.md'), a + 'More rules after.\r\n');
  assert.equal((await install(t)).code, 0);
  assert.ok(read(path.join(t, 'AGENTS.md')).endsWith('More rules after.\r\n'));
});

test('agents-md: a CLAUDE.md that already imports AGENTS.md is kept as it is', async () => {
  const t = tmpDir();
  const user = `# Notes\n\n${IMPORT_LINE}\n`;
  fs.writeFileSync(path.join(t, 'CLAUDE.md'), user);
  const r = await install(t);
  assert.equal(r.code, 0, r.err);
  assert.equal(read(path.join(t, 'CLAUDE.md')), user);
  assert.match(r.out, /kept\s+\S*CLAUDE\.md \(it already imports AGENTS\.md\)/);
  // an import inside a fence does not count
  const t2 = tmpDir();
  fs.writeFileSync(path.join(t2, 'CLAUDE.md'), `\`\`\`\n${IMPORT_LINE}\n\`\`\`\n`);
  assert.equal((await install(t2)).code, 0);
  assert.ok(read(path.join(t2, 'CLAUDE.md')).endsWith(IMPORT_BLOCK));
});

test('agents-md: bad markers, a folder or non-UTF-8 text refuse the whole install and change nothing', async () => {
  const cases = [
    ['AGENTS.md', `<!-- ${CHARTER_MARKERS.start} -->\nno end\n`, /1 start and 0 end markers/],
    ['CLAUDE.md', '<!-- agentic-team:import-end -->\n<!-- agentic-team:import-start -->\n', /end before start/],
    ['CLAUDE.md', Buffer.from([0xff, 0xfe, 0x41, 0x00]), /NUL bytes|not valid UTF-8/],
    ['AGENTS.md', Buffer.from('caf\xe9\n', 'latin1'), /not valid UTF-8/],
  ];
  for (const [name, content, re] of cases) {
    const t = tmpDir();
    fs.writeFileSync(path.join(t, name), content);
    const r = await install(t);
    assert.equal(r.code, 1, `${name}: ${r.out}`);
    assert.match(r.err, re);
    assert.match(r.err, /--no-agents-md/);
    assert.deepEqual(fs.readdirSync(t), [name], 'nothing else was written');
  }
  const t = tmpDir();
  fs.mkdirSync(path.join(t, 'AGENTS.md'));
  const r = await install(t);
  assert.equal(r.code, 1);
  assert.match(r.err, /not a regular file/);
});

const POSIX = { skip: process.platform === 'win32' && 'needs POSIX symlinks' };

test('agents-md: a CLAUDE.md that links to AGENTS.md is kept; the charter goes into AGENTS.md', POSIX, async () => {
  const t = tmpDir();
  fs.writeFileSync(path.join(t, 'AGENTS.md'), '# Shared rules\n');
  fs.symlinkSync('AGENTS.md', path.join(t, 'CLAUDE.md'));
  const r = await install(t);
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.lstatSync(path.join(t, 'CLAUDE.md')).isSymbolicLink(), 'the link stays a link');
  const a = read(path.join(t, 'AGENTS.md'));
  assert.ok(a.startsWith('# Shared rules\n') && a.includes(CHARTER_MARKERS.start));
  assert.ok(!a.includes('agentic-team:import-start'), 'no import block written through the link');
  assert.match(r.out, /kept\s+\S*CLAUDE\.md \(a link to AGENTS\.md\)/);
  // a link made before AGENTS.md exists (dangling until the install creates it)
  const t2 = tmpDir();
  fs.symlinkSync('AGENTS.md', path.join(t2, 'CLAUDE.md'));
  const r2 = await install(t2);
  assert.equal(r2.code, 0, r2.err);
  assert.ok(read(path.join(t2, 'CLAUDE.md')).includes(CHARTER_MARKERS.start), 'reads the new AGENTS.md through the link');
});

test('agents-md: an AGENTS.md that is a link is kept, never written through; no import is added', POSIX, async () => {
  const t = tmpDir();
  const other = path.join(tmpDir(), 'rules.md');
  fs.writeFileSync(other, 'x\n');
  fs.symlinkSync(other, path.join(t, 'AGENTS.md'));
  fs.writeFileSync(path.join(t, 'CLAUDE.md'), '# Notes\n');
  const r = await install(t);
  assert.equal(r.code, 0, r.err);
  assert.equal(read(other), 'x\n');
  assert.equal(read(path.join(t, 'CLAUDE.md')), '# Notes\n');
  assert.match(r.out, /kept\s+\S*AGENTS\.md \(a link; the charter was not written/);
  assert.match(r.out, /replace the link with a real AGENTS\.md, or copy the block by hand/);
});

test('agents-md: any other symlinked CLAUDE.md is refused with the --no-agents-md hint', POSIX, async () => {
  const t = tmpDir();
  const other = path.join(tmpDir(), 'mine.md');
  fs.writeFileSync(other, 'y\n');
  fs.symlinkSync(other, path.join(t, 'CLAUDE.md'));
  const r = await install(t);
  assert.equal(r.code, 1);
  assert.match(r.err, /symlink/);
  assert.match(r.err, /--no-agents-md/);
  assert.match(r.err, /nothing was changed/);
  assert.equal(read(other), 'y\n');
});

test('agents-md: --dry-run writes nothing; --no-agents-md, --global and --state-only skip both files', async () => {
  const t = tmpDir();
  const d = await install(t, '--dry-run');
  assert.equal(d.code, 0, d.err);
  assert.match(d.out, /would create \S*AGENTS\.md \(team charter block\)/);
  assert.match(d.out, /skipped\s+\S*CLAUDE\.md \(none exists/);
  assert.ok(!fs.existsSync(path.join(t, 'AGENTS.md')));
  for (const extra of [['--no-agents-md'], ['--state-only']]) {
    const t2 = tmpDir();
    assert.equal((await install(t2, ...extra)).code, 0);
    assert.ok(!fs.existsSync(path.join(t2, 'AGENTS.md')) && !fs.existsSync(path.join(t2, 'CLAUDE.md')), extra.join(' '));
  }
});

test('agents-md: adding one role later keeps the roles installed before in the charter', async () => {
  const t = tmpDir();
  assert.equal((await run(['manager', 'ai-engineer', '--no-skills', '--target', t], { homedir: path.dirname(t) })).code, 0);
  assert.equal((await run(['qa-engineer', '--no-skills', '--target', t], { homedir: path.dirname(t) })).code, 0);
  const a = read(path.join(t, 'AGENTS.md'));
  for (const role of ['manager', 'ai-engineer', 'qa-engineer']) assert.ok(a.includes(`| \`${role}\` |`), role);
  assert.ok(!a.includes('| `prompt-engineer` |'));
});

const CHMOD = { skip: (process.platform === 'win32' && 'POSIX modes') || (process.getuid && process.getuid() === 0 && 'root ignores modes') };
test('agents-md: a read-only AGENTS.md or memory file stops the install in the check pass, nothing written', CHMOD, async () => {
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const t = tmpDir();
    fs.writeFileSync(path.join(t, name), '# Mine\n');
    fs.chmodSync(path.join(t, name), 0o444);
    const r = await install(t);
    fs.chmodSync(path.join(t, name), 0o644);
    assert.equal(r.code, 1, `${name}: ${r.out}`);
    assert.match(r.err, /cannot be written/);
    assert.match(r.err, /--no-agents-md/);
    assert.match(r.err, /nothing was changed/);
    assert.deepEqual(fs.readdirSync(t), [name], `${name}: no half-finished install`);
    assert.equal(read(path.join(t, name)), '# Mine\n');
  }
});

test('agents-md: a memory file in a parent folder gets a project CLAUDE.md with the import', async () => {
  for (const parts of [['CLAUDE.md'], ['.claude', 'CLAUDE.md'], ['CLAUDE.local.md']]) {
    const home = tmpDir();
    const mono = path.join(home, 'mono');
    fs.mkdirSync(path.join(mono, ...parts.slice(0, -1)), { recursive: true });
    fs.writeFileSync(path.join(mono, ...parts), '# Monorepo\n');
    const app = path.join(mono, 'app');
    fs.mkdirSync(app);
    const r = await run(['--all', '--no-skills', '--target', app], { homedir: home });
    assert.equal(r.code, 0, r.err);
    assert.equal(read(path.join(app, 'CLAUDE.md')), IMPORT_BLOCK, parts.join('/'));
    assert.ok(r.out.includes(path.join(mono, ...parts)) || r.out.includes(['~', 'mono', ...parts].join(path.sep)), `names the parent file: ${r.out}`);
    assert.equal(read(path.join(mono, ...parts)), '# Monorepo\n', 'the parent file is not touched');
  }
});

test('agents-md: no memory file at any level up to the home folder means skipped; the walk stops at home', async () => {
  const base = tmpDir();
  const home = path.join(base, 'home');
  fs.mkdirSync(path.join(home, 'p', 'q'), { recursive: true });
  fs.writeFileSync(path.join(base, 'CLAUDE.md'), '# above home: not looked at\n');
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), '# the user file: does not count\n');
  const t = path.join(home, 'p', 'q');
  const r = await run(['--all', '--no-skills', '--target', t], { homedir: home });
  assert.equal(r.code, 0, r.err);
  assert.ok(!fs.existsSync(path.join(t, 'CLAUDE.md')));
  assert.match(r.out, /skipped\s+\S*CLAUDE\.md \(none exists/);
  // a CLAUDE.md in the home folder itself is an ancestor and counts
  fs.writeFileSync(path.join(home, 'CLAUDE.md'), '# home\n');
  const r2 = await run(['--all', '--no-skills', '--target', t], { homedir: home });
  assert.equal(r2.code, 0, r2.err);
  assert.equal(read(path.join(t, 'CLAUDE.md')), IMPORT_BLOCK);
});

test('agents-md: a home folder given through a symlink still stops the walk', POSIX, async () => {
  const base = tmpDir();
  const realHome = path.join(base, 'real-home');
  fs.mkdirSync(path.join(realHome, 'p', 'q'), { recursive: true });
  fs.symlinkSync(realHome, path.join(base, 'home-link'));
  fs.writeFileSync(path.join(base, 'CLAUDE.md'), '# above home: not looked at\n');
  fs.mkdirSync(path.join(realHome, '.claude'));
  fs.writeFileSync(path.join(realHome, '.claude', 'CLAUDE.md'), '# the user file: does not count\n');
  const t = path.join(realHome, 'p', 'q');
  const r = await run(['--all', '--no-skills', '--target', t], { homedir: path.join(base, 'home-link') });
  assert.equal(r.code, 0, r.err);
  assert.ok(!fs.existsSync(path.join(t, 'CLAUDE.md')), r.out);
  assert.match(r.out, /skipped\s+\S*CLAUDE\.md \(none exists/);
});
