import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creditLines, testCounts } from '../scripts/selftest.mjs';

test('selftest credit check: only trailers and AI credit lines count, not the word in a subject', () => {
  const ok = 'Fix the claude --agent launcher\n\nThe CLAUDE.md block writer now keeps CRLF.\n';
  assert.deepEqual(creditLines(ok), []);
  const trailer = `Co-Authored-By: Bot <${['bot', 'x.invalid'].join('@')}>`;
  const bad = `Add a thing\n\n${trailer}\nClaude-Session: abc\n🤖 Generated with [Claude Code](x)\n`;
  assert.equal(creditLines(bad).length, 3);
});

test('selftest reads the spec reporter summary', () => {
  assert.deepEqual(testCounts('✔ a\nℹ tests 2\nℹ pass 2\nℹ fail 0\n'), { pass: 2, fail: 0 });
  assert.deepEqual(testCounts('TAP version 13\n# pass 2\n'), { pass: null, fail: null });
});
