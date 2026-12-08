// Proof that a test run leaves no agentic-* folder behind in the temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, tmpDir } from './helpers.mjs';

const helpersUrl = pathToFileURL(path.join(ROOT, 'test', 'helpers.mjs')).href;

// Run a snippet that uses the helpers in a child process whose temp folder is `tmp`.
function child(tmp, body) {
  const code = `import { tmpDir, repoCopy } from ${JSON.stringify(helpersUrl)};\n${body}`;
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp },
  });
}
const names = (dir) => fs.readdirSync(dir).sort();

test('temp folders made by the helpers are removed when the process ends', () => {
  const tmp = tmpDir('agentic-cleanup-');
  const before = names(tmp);
  const r = child(tmp, `tmpDir('agentic-a-'); tmpDir('agentic-b-'); repoCopy();`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(names(tmp), before);
});

test('they are removed when the process exits early with an error code', () => {
  const tmp = tmpDir('agentic-cleanup-');
  const r = child(tmp, `tmpDir('agentic-a-'); process.exit(3);`);
  assert.equal(r.status, 3, r.stderr);
  assert.deepEqual(names(tmp), []);
});

test('a folder the helpers did not create is left alone', () => {
  const tmp = tmpDir('agentic-cleanup-');
  const mine = path.join(tmp, 'agentic-not-mine');
  fs.mkdirSync(mine);
  fs.writeFileSync(path.join(mine, 'keep.txt'), 'x');
  const r = child(tmp, `tmpDir('agentic-a-');`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(names(tmp), ['agentic-not-mine']);
  assert.equal(fs.readFileSync(path.join(mine, 'keep.txt'), 'utf8'), 'x');
});

test('a read-only file inside a temp folder does not stop the cleanup', () => {
  const tmp = tmpDir('agentic-cleanup-');
  const r = child(tmp, `import('node:fs').then((fs) => { const d = tmpDir('agentic-ro-'); const f = d + '/ro.txt'; fs.writeFileSync(f, 'x'); fs.chmodSync(f, 0o444); });`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(names(tmp), []);
});

test('a killed process (SIGTERM) removes its temp folders', { timeout: 15000, skip: process.platform === 'win32' && 'Windows has no real SIGTERM' }, async () => {
  const tmp = tmpDir('agentic-cleanup-');
  const code = `import { tmpDir } from ${JSON.stringify(helpersUrl)};\ntmpDir('agentic-sig-'); console.log('ready'); setInterval(() => {}, 1000);`;
  const c = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp } });
  try {
    let err = '';
    c.stderr.on('data', (d) => { err += d; });
    await new Promise((resolve, reject) => {
      c.once('error', reject);
      c.once('close', (exitCode) => reject(new Error(`child exited ${exitCode} before ready: ${err}`)));
      c.stdout.on('data', (d) => { if (String(d).includes('ready')) { c.removeAllListeners('close'); resolve(); } });
    });
    assert.equal(names(tmp).length, 1);
    const closed = new Promise((resolve) => c.once('close', (_code, signal) => resolve(signal)));
    c.kill('SIGTERM');
    await closed;
    assert.deepEqual(names(tmp), []);
  } finally {
    c.kill('SIGKILL');
  }
});
