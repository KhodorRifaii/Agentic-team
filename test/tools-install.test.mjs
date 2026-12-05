// The installer's --tools option: agent files for other coding tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { main } from '../install.mjs';
import { ROOT, tmpDir } from './helpers.mjs';

async function run(args) {
  const outLines = [];
  const errLines = [];
  const io = {
    out: (s) => outLines.push(s), err: (s) => errLines.push(s), env: {}, platform: process.platform,
    homedir: tmpDir('agentic-home-'), spawn: () => { throw new Error('runner must not be called'); },
    execPath: process.execPath, stdin: Readable.from([]), nodeVersion: '22.20.0', src: ROOT,
  };
  let code;
  try { code = await main(args, io); } catch (e) { if (typeof e.code === 'number') code = e.code; else throw e; }
  return { code, out: outLines.join('\n'), err: errLines.join('\n') };
}
const ROLES = ['ai-engineer', 'manager', 'marketing-specialist', 'prompt-engineer', 'qa-engineer'];

test('tools: --tools codex,antigravity generates one file per role and tool; a re-run changes nothing', async () => {
  const t = tmpDir();
  const r = await run(['--all', '--no-skills', '--target', t, '--tools', 'codex,antigravity']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(fs.readdirSync(path.join(t, '.codex', 'agents')).sort(), ROLES.map((x) => `${x}.toml`));
  assert.deepEqual(fs.readdirSync(path.join(t, '.agents', 'agents')).sort(), ROLES.map((x) => `${x}.md`));
  assert.match(fs.readFileSync(path.join(t, '.codex', 'agents', 'qa-engineer.toml'), 'utf8'), /^name = "qa-engineer"$/m);
  const r2 = await run(['--all', '--no-skills', '--target', t, '--tools', 'codex,antigravity']);
  assert.equal(r2.code, 0, r2.err);
  assert.ok(!/generated  /.test(r2.out), r2.out);
  assert.equal((r2.out.match(/unchanged\s+\S*\.(toml|md)\b/g) || []).filter((l) => /agents[\\/]/.test(l)).length >= 10, true);
});

test('tools: without --tools nothing is generated; one tool generates only its files', async () => {
  const t = tmpDir();
  assert.equal((await run(['qa-engineer', '--no-skills', '--target', t])).code, 0);
  assert.ok(!fs.existsSync(path.join(t, '.codex')) && !fs.existsSync(path.join(t, '.agents')));
  assert.equal((await run(['qa-engineer', '--no-skills', '--target', t, '--tools', 'codex'])).code, 0);
  assert.deepEqual(fs.readdirSync(path.join(t, '.codex', 'agents')), ['qa-engineer.toml']);
  assert.ok(!fs.existsSync(path.join(t, '.agents')));
});

test('tools: an edited generated file is a conflict (nothing changed) until --force', async () => {
  const t = tmpDir();
  assert.equal((await run(['qa-engineer', '--no-skills', '--target', t, '--tools', 'codex'])).code, 0);
  const f = path.join(t, '.codex', 'agents', 'qa-engineer.toml');
  fs.writeFileSync(f, 'my edit\n');
  const r = await run(['qa-engineer', '--no-skills', '--target', t, '--tools', 'codex,antigravity']);
  assert.equal(r.code, 1);
  assert.match(r.err, /qa-engineer\.toml/);
  assert.equal(fs.readFileSync(f, 'utf8'), 'my edit\n');
  assert.ok(!fs.existsSync(path.join(t, '.agents')), 'the check pass stopped before any write');
  const r2 = await run(['qa-engineer', '--no-skills', '--target', t, '--tools', 'codex', '--force']);
  assert.equal(r2.code, 0, r2.err);
  assert.match(fs.readFileSync(f, 'utf8'), /^name = "qa-engineer"$/m);
});

test('tools: unknown or repeated tools, and --global or --state-only, are refused before anything is written', async () => {
  for (const args of [['--tools', 'cursor'], ['--tools', 'codex,codex'], ['--tools', 'codex,'], ['--tools'], ['--tools', 'codex', '--state-only'], ['--tools', 'codex', '--global'], ['--tools', '__proto__']]) {
    const t = tmpDir();
    const r = await run(['qa-engineer', '--no-skills', '--target', t, ...args]);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /--tools|tool/, args.join(' '));
    assert.deepEqual(fs.readdirSync(t), [], args.join(' '));
  }
});

test('tools: --dry-run lists the generated files and writes nothing', async () => {
  const t = tmpDir();
  const r = await run(['--all', '--no-skills', '--target', t, '--tools', 'antigravity', '--dry-run']);
  assert.equal(r.code, 0, r.err);
  assert.equal((r.out.match(/would generate \S*\.agents[\\/]agents[\\/]\S+\.md/g) || []).length, ROLES.length);
  assert.deepEqual(fs.readdirSync(t), []);
});

test('tools: a symlinked .codex folder is refused', { skip: process.platform === 'win32' && 'needs POSIX symlinks' }, async () => {
  const t = tmpDir();
  const elsewhere = tmpDir();
  fs.symlinkSync(elsewhere, path.join(t, '.codex'));
  const r = await run(['qa-engineer', '--no-skills', '--target', t, '--tools', 'codex']);
  assert.equal(r.code, 1);
  assert.match(r.err, /symlink/);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});
