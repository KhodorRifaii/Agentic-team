import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tmpDir } from './helpers.mjs';

// The tool runs from an installed copy: <project>/.agentic-team/bin/board-append.mjs
function project() {
  const p = tmpDir('agentic-board-');
  const team = path.join(p, '.agentic-team');
  fs.mkdirSync(path.join(team, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(team, 'lessons'));
  fs.copyFileSync(path.join(ROOT, 'scripts', 'board-append.mjs'), path.join(team, 'bin', 'board-append.mjs'));
  fs.writeFileSync(path.join(team, 'board.md'), '| id | owner | status | one-line result | date |\n|---|---|---|---|---|\n');
  fs.writeFileSync(path.join(team, 'lessons', 'qa-engineer.md'), '# Lessons\n');
  return { p, team };
}
const run = (team, args, input) => spawnSync(process.execPath, [path.join(team, 'bin', 'board-append.mjs'), ...args], { input, encoding: 'utf8', cwd: path.dirname(team) });

test('win7: board append takes the first stdin line, keeps the apostrophe, strips pipe and backslash, never shrinks', () => {
  const { team } = project();
  const before = fs.readFileSync(path.join(team, 'board.md'), 'utf8');
  const r = run(team, ['board', 'T1', 'qa-engineer', 'done', '2026-12-01'], "it's | done \\ $(id) `id`\r\nsecond line ignored\n");
  assert.equal(r.status, 0, r.stderr);
  const after = fs.readFileSync(path.join(team, 'board.md'), 'utf8');
  assert.ok(after.startsWith(before));
  assert.equal(after.slice(before.length), "| T1 | qa-engineer | done | it's  done  $(id) `id` | 2026-12-01 |\n");
  assert.ok(after.split('\n').length > before.split('\n').length);
});

test('win7: lesson append writes one dated line to the role file', () => {
  const { team } = project();
  const r = run(team, ['lesson', 'qa-engineer', '2026-12-01'], 'check the exit code (why: it was ignored)\n');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(team, 'lessons', 'qa-engineer.md'), 'utf8'), '# Lessons\n- 2026-12-01: check the exit code (why: it was ignored)\n');
});

test('win7: bad fields, empty text, a missing board and a symlinked board are refused', () => {
  const { team } = project();
  const board = path.join(team, 'board.md');
  const before = fs.readFileSync(board, 'utf8');
  for (const args of [['board', 'T1', 'qa engineer', 'done', '2026-12-01'], ['board', 'T1;id', 'x', 'done', '2026-12-01'], ['board', 'T1', 'x', 'done', 'today'], ['lesson', '../x', '2026-12-01'], ['wipe']]) {
    assert.equal(run(team, args, 'text\n').status, 1, args.join(' '));
  }
  assert.equal(run(team, ['board', 'T1', 'x', 'done', '2026-12-01'], '\n').status, 1);
  assert.equal(fs.readFileSync(board, 'utf8'), before);
  if (process.platform !== 'win32') {
    const away = path.join(tmpDir(), 'away.md');
    fs.writeFileSync(away, 'away\n');
    fs.rmSync(board);
    fs.symlinkSync(away, board);
    const r = run(team, ['board', 'T1', 'x', 'done', '2026-12-01'], 'text\n');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /symlink/);
    assert.equal(fs.readFileSync(away, 'utf8'), 'away\n');
  }
  fs.rmSync(board, { force: true });
  assert.match(run(team, ['board', 'T1', 'x', 'done', '2026-12-01'], 'text\n').stderr, /missing file/);
});

test('win7: two appends in a row only ever grow the board', () => {
  const { team } = project();
  const board = path.join(team, 'board.md');
  let n = fs.readFileSync(board, 'utf8').split('\n').length;
  for (const id of ['T1', 'T2']) {
    assert.equal(run(team, ['board', id, 'manager', 'done', '2026-12-01'], 'ok\n').status, 0);
    const m = fs.readFileSync(board, 'utf8').split('\n').length;
    assert.equal(m, n + 1);
    n = m;
  }
});

test('impossible dates are refused for board rows and lessons; real ones pass', () => {
  const { team } = project();
  const board = path.join(team, 'board.md');
  const before = fs.readFileSync(board, 'utf8');
  for (const d of ['2026-13-99', '2026-02-30', '2026-00-10', '2025-02-29', '2026-04-31']) {
    for (const args of [['board', 'T1', 'x', 'done', d], ['lesson', 'qa-engineer', d]]) {
      const r = run(team, args, 'text\n');
      assert.equal(r.status, 1, d);
      assert.match(r.stderr, /date must be a real calendar day: YYYY-MM-DD/, d);
    }
  }
  assert.equal(fs.readFileSync(board, 'utf8'), before);
  assert.equal(run(team, ['board', 'T1', 'x', 'done', '2028-02-29'], 'text\n').status, 0);
});

test('board-append same(): NFC and NFD names match on darwin and win32, not on linux', async () => {
  const { same } = await import('../scripts/board-append.mjs');
  const nfc = '/p/Caf\u00e9';
  const nfd = '/p/cafe\u0301';
  assert.equal(same(nfc, nfd, 'darwin'), true);
  assert.equal(same(nfc, nfd, 'win32'), true);
  assert.equal(same(nfc, nfd, 'linux'), false);
  assert.equal(same('/p/A', '/p/a', 'darwin'), true);
});

test('board-append sameEntry (the inlined copy): a Windows 8.3 short name is the same entry, a junction to a sibling is not', async () => {
  const { sameEntry } = await import('../scripts/board-append.mjs');
  const { fakeFs } = await import('./helpers.mjs');
  const f = fakeFs({
    'C:\\Home': { type: 'dir' },
    'C:\\Home\\runneradmin': { type: 'dir' },
    'C:\\Home\\RUNNER~1': { type: 'short', to: 'C:\\Home\\runneradmin' },
    'C:\\Home\\J': { type: 'junction', to: 'C:\\Home\\runneradmin' },
  });
  assert.equal(sameEntry('C:\\Home\\RUNNER~1', 'C:\\Home\\runneradmin', 'C:\\Home', f, path.win32, 'win32'), true);
  assert.equal(sameEntry('C:\\Home\\J', 'C:\\Home\\runneradmin', 'C:\\Home', f, path.win32, 'win32'), false);
  assert.equal(sameEntry('C:\\Home\\RUNNER~1', 'C:\\Other\\runneradmin', 'C:\\Home', f, path.win32, 'win32'), false, 'a different real parent is never the same entry');
});

test('board append refuses text over 120 characters and writes nothing; exactly 120 passes', () => {
  const { team } = project();
  const file = path.join(team, 'board.md');
  const before = fs.readFileSync(file, 'utf8');
  const long = run(team, ['board', 'T2', 'qa-engineer', 'done', '2026-12-01'], `${'x'.repeat(121)}\n`);
  assert.equal(long.status, 1);
  assert.match(long.stderr, /121 characters; the limit is 120/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  const ok = run(team, ['board', 'T2', 'qa-engineer', 'done', '2026-12-01'], `${'x'.repeat(120)}\n`);
  assert.equal(ok.status, 0, ok.stderr);
});
