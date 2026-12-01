import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isMain } from '../scripts/lib/main.mjs';
import { onPath } from '../scripts/lib/npx.mjs';
import { ROOT, tmpDir } from './helpers.mjs';

const symlinkOk = process.platform !== 'win32';

// Run each script by an absolute path that goes through a symlinked folder.
test('every script runs when started through a symlinked folder (no silent no-op)', { skip: !symlinkOk }, () => {
  const d = tmpDir('agentic-link-');
  const link = path.join(d, 'repo-link');
  fs.symlinkSync(ROOT, link);
  const run = (rel, args) => spawnSync(process.execPath, [path.join(link, ...rel.split('/')), ...args], { encoding: 'utf8' });
  let r = run('install.mjs', ['--help']);
  assert.equal(r.status, 0); assert.match(r.stdout, /^Usage: node install\.mjs/);
  r = run('scripts/validate.mjs', ['--help']);
  assert.equal(r.status, 0); assert.match(r.stdout, /^usage: node scripts\/validate\.mjs/);
  r = run('scripts/build-skills-md.mjs', ['--check']);
  assert.equal(r.status, 0); assert.match(r.stdout, /SKILLS\.md is up to date/);
  r = run('scripts/check-readme.mjs', []);
  assert.equal(r.status, 0); assert.match(r.stdout, /^(SKIP|README OK)/);
  r = run('scripts/claude-md-block.mjs', []);
  assert.equal(r.status, 2); assert.match(r.stderr, /^usage: node scripts\/claude-md-block\.mjs/);
  r = run('scripts/board-append.mjs', ['nonsense']);
  assert.equal(r.status, 1); assert.match(r.stderr, /^error: /);
});

test('isMain compares real paths and is false for another file or no argv', { skip: !symlinkOk }, () => {
  const d = tmpDir('agentic-main-');
  const real = path.join(d, 'real');
  fs.mkdirSync(real);
  fs.writeFileSync(path.join(real, 'x.mjs'), '');
  fs.symlinkSync(real, path.join(d, 'link'));
  const url = new URL(`file://${path.join(real, 'x.mjs')}`).href;
  assert.equal(isMain(url, path.join(d, 'link', 'x.mjs')), true);
  assert.equal(isMain(url, path.join(real, 'x.mjs')), true);
  assert.equal(isMain(url, path.join(d, 'other.mjs')), false);
  assert.equal(isMain(url, undefined), false);
});

test('onPath skips relative PATH entries (they would resolve from the target folder)', () => {
  const bin = tmpDir('agentic-relbin-');
  fs.writeFileSync(path.join(bin, 'npx'), '');
  const env = (p) => ({ env: { PATH: p, PATHEXT: '' }, path, fs, platform: 'linux' });
  assert.equal(onPath('npx', env(bin)), true);
  const rel = path.relative(process.cwd(), bin);
  assert.ok(!path.isAbsolute(rel));
  assert.equal(onPath('npx', env(rel)), false);
});
