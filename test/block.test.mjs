import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmpDir } from './helpers.mjs';

const SCRIPT = path.join(ROOT, 'scripts', 'claude-md-block.mjs');
const BLOCK = '<!-- agentic-team:start -->\n## Agentic team\nNEW BLOCK\n<!-- agentic-team:end -->\n';

function setup(content, { blockText = BLOCK, blockDir = 'blk dir\\new' } = {}) {
  const d = tmpDir('agentic-block-');
  const proj = path.join(d, 'proj');
  fs.mkdirSync(proj);
  const bdir = path.join(d, blockDir);
  fs.mkdirSync(bdir, { recursive: true });
  const blk = path.join(bdir, 'block.md');
  fs.writeFileSync(blk, blockText);
  if (content !== null) fs.writeFileSync(path.join(proj, 'CLAUDE.md'), content);
  return { d, proj, blk, file: path.join(proj, 'CLAUDE.md') };
}
const run = (proj, blk) => spawnSync(process.execPath, [SCRIPT, '--block', blk], { cwd: proj, encoding: 'utf8' });

test('block: a fresh project gets the block; a second run changes nothing (one start marker)', () => {
  const s = setup(null);
  assert.equal(run(s.proj, s.blk).status, 0);
  assert.equal(fs.readFileSync(s.file, 'utf8'), BLOCK);
  assert.equal(run(s.proj, s.blk).status, 0);
  const t = fs.readFileSync(s.file, 'utf8');
  assert.equal(t, BLOCK);
  assert.equal(t.split('agentic-team:start').length - 1, 1);
});

test('block: one block is replaced and every other line stays byte for byte; mode stays', { skip: process.platform === 'win32' }, () => {
  const s = setup('head\n  keep me \n<!-- agentic-team:start -->\nOLD\n<!-- agentic-team:end -->\ntail\n');
  fs.chmodSync(s.file, 0o644);
  const r = run(s.proj, s.blk);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(s.file, 'utf8'), `head\n  keep me \n${BLOCK}tail\n`);
  assert.equal(fs.statSync(s.file).mode & 0o777, 0o644);
});

test('block: a file without markers gets the block after a blank line', () => {
  const s = setup('user rules\n');
  assert.equal(run(s.proj, s.blk).status, 0);
  assert.equal(fs.readFileSync(s.file, 'utf8'), `user rules\n\n${BLOCK}`);
  const n = setup('no newline at end');
  assert.equal(run(n.proj, n.blk).status, 0);
  assert.equal(fs.readFileSync(n.file, 'utf8'), `no newline at end\n\n${BLOCK}`);
});

const malformed = {
  'two blocks': 'x\n<!-- agentic-team:start -->\n1\n<!-- agentic-team:end -->\n<!-- agentic-team:start -->\n2\n<!-- agentic-team:end -->\n',
  'start only': 'top\n<!-- agentic-team:start -->\nold\nKEEP-ME-AFTER\nlast line\n',
  'end only': 'a\n<!-- agentic-team:end -->\nb\n',
  'end before start': '<!-- agentic-team:end -->\nmid\n<!-- agentic-team:start -->\n',
  'both markers on one line': '<!-- agentic-team:start --><!-- agentic-team:end -->\n',
};
for (const [name, content] of Object.entries(malformed)) {
  test(`block: ${name} is refused with STOP and the file is unchanged`, () => {
    const s = setup(content);
    const r = run(s.proj, s.blk);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^STOP: /);
    assert.equal(fs.readFileSync(s.file, 'utf8'), content);
  });
}

test('block: a symlinked CLAUDE.md is refused and its target is untouched', { skip: process.platform === 'win32' }, () => {
  const s = setup(null);
  const target = path.join(s.d, 'outside.md');
  fs.writeFileSync(target, 'target text\n');
  fs.symlinkSync(target, s.file);
  const r = run(s.proj, s.blk);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /STOP: .*symlink/);
  assert.equal(fs.readFileSync(target, 'utf8'), 'target text\n');
  assert.ok(fs.lstatSync(s.file).isSymbolicLink());
});

test('block: a folder named CLAUDE.md is refused', () => {
  const s = setup(null);
  fs.mkdirSync(s.file);
  const r = run(s.proj, s.blk);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not a regular file/);
});

test('block: a CRLF file keeps CRLF and its other lines exactly', () => {
  const content = 'head\r\n<!-- agentic-team:start -->\r\nOLD\r\n<!-- agentic-team:end -->\r\ntail\r\n';
  const s = setup(content);
  assert.equal(run(s.proj, s.blk).status, 0);
  assert.equal(fs.readFileSync(s.file, 'utf8'), `head\r\n${BLOCK.replace(/\n/g, '\r\n')}tail\r\n`);
});

test('block: an empty block file or one without markers is refused; no file is created', () => {
  for (const blockText of ['', '   \n', 'no markers here\n', '<!-- agentic-team:start -->\nonly start\n', 'only end\n<!-- agentic-team:end -->\n',
    '<!-- agentic-team:start -->\n<!-- agentic-team:start -->\n<!-- agentic-team:end -->\n']) {
    const s = setup(null, { blockText });
    const r = run(s.proj, s.blk);
    assert.equal(r.status, 1);
    assert.equal(fs.existsSync(s.file), false);
  }
});

test('block: the block path may contain a backslash and a space', () => {
  const s = setup('x\n', { blockDir: 'a b\\c d' });
  assert.ok(s.blk.includes(' ') && s.blk.includes('\\'));
  assert.equal(run(s.proj, s.blk).status, 0);
  assert.ok(fs.readFileSync(s.file, 'utf8').includes('NEW BLOCK'));
});

test('block: no leftover temporary files', () => {
  const s = setup('head\n<!-- agentic-team:start -->\nOLD\n<!-- agentic-team:end -->\n');
  run(s.proj, s.blk);
  assert.deepEqual(fs.readdirSync(s.proj), ['CLAUDE.md']);
});
