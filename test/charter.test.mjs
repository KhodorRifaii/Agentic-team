import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildCharter, hasManualImport, IMPORT_LINE, IMPORT_BLOCK, CHARTER_MARKERS, IMPORT_MARKERS } from '../scripts/lib/charter.mjs';
import { plan, START, END } from '../scripts/claude-md-block.mjs';
import { ROOT } from './helpers.mjs';

const template = fs.readFileSync(path.join(ROOT, 'templates', 'agents-md.md'), 'utf8');
const roster = JSON.parse(fs.readFileSync(path.join(ROOT, 'roster.json'), 'utf8')).agents;
const charter = buildCharter(template, roster);

test('charter: one row per role, size limits (150 lines, 32 KiB Codex cap), markers once', () => {
  for (const r of roster) assert.ok(charter.includes(`| \`${r.name}\` |`), r.name);
  assert.ok(charter.includes('| `qa-engineer` |') && /\| `qa-engineer` \|[^\n]*\| no \|/.test(charter));
  assert.ok(/\| `ai-engineer` \|[^\n]*\| yes \|/.test(charter));
  assert.ok(charter.split('\n').length < 150, `${charter.split('\n').length} lines`);
  assert.ok(Buffer.byteLength(charter) < 32 * 1024);
  assert.equal(charter.split(CHARTER_MARKERS.start).length, 2);
  assert.equal(charter.split(CHARTER_MARKERS.end).length, 2);
  assert.ok(!charter.includes('{{'), 'no placeholder left');
});

test('charter: keeps the core rules and names all three board modes', () => {
  for (const s of [
    'Never post, send, publish, spend, deploy, install, delete or contact anyone without the human\'s yes',
    'only the brief and the path to the work, never the builder\'s own summary',
    'QA never edits the work',
    'As a subagent, a role never writes `board.md`',
    'The manager runs as the main session and writes the board itself',
    'a role with a shell appends its row with `node .agentic-team/bin/board-append.mjs`',
    'a role without a shell prints the row and asks the human to pass it on',
    'only one role-identity run in Antigravity',
    'The guardrail hook does not run there, except in Codex with `--tools codex`, where it is installed but UNVERIFIED',
    'State folder: if `.agentic-team/memory.json` exists',
  ]) assert.ok(charter.includes(s), s);
});

test('charter: job cells escape pipes and drop line breaks', () => {
  const c = buildCharter(template, [{ name: 'x-role', job: 'a | b\nc', edits_code: false }]);
  assert.ok(c.includes('| `x-role` | a \\| b c | no |'), c);
  assert.throws(() => buildCharter('no placeholder', roster));
  assert.throws(() => buildCharter(template, [{ name: 'x-role', job: 'ends <!-- agentic-team:charter-end -->', edits_code: false }]), /block marker/);
});

test('charter: no marker string contains another (they live next to the /assemble block)', () => {
  const all = [START, END, CHARTER_MARKERS.start, CHARTER_MARKERS.end, IMPORT_MARKERS.start, IMPORT_MARKERS.end];
  for (const a of all) for (const b of all) if (a !== b) assert.ok(!a.includes(b), `${a} contains ${b}`);
});

test('charter: the import block goes next to an /assemble block; a re-run replaces only itself', () => {
  const assembleBlock = `<!-- ${START} -->\nteam notes\n<!-- ${END} -->\n`;
  const user = '# My project\n\nKeep tabs.\n\n' + assembleBlock + 'tail line\n';
  const p1 = plan(user, IMPORT_BLOCK, IMPORT_MARKERS);
  assert.equal(p1.action, 'appended');
  assert.ok(p1.text.startsWith(user));
  assert.ok(p1.text.endsWith(IMPORT_BLOCK));
  const p2 = plan(p1.text, IMPORT_BLOCK, IMPORT_MARKERS);
  assert.equal(p2.action, 'replaced');
  assert.equal(p2.text, p1.text);
  // the /assemble block is still handled by the default markers
  assert.equal(plan(p1.text, assembleBlock).action, 'replaced');
});

test('charter: CRLF AGENTS.md keeps CRLF and every byte outside the block', () => {
  const user = 'Our rules\r\n\r\n- tabs\r\n';
  const p = plan(user, charter, CHARTER_MARKERS);
  assert.ok(p.text.startsWith(user));
  assert.ok(!/[^\r]\n/.test(p.text), 'only CRLF line endings');
});

test('charter: a manual @AGENTS.md import counts only alone on its line, outside fences and comments', () => {
  assert.equal(hasManualImport(`# x\n${IMPORT_LINE}\n`), true);
  assert.equal(hasManualImport('# x\r\n  @./AGENTS.md  \r\n'), true);
  assert.equal(hasManualImport(`\`\`\`\n${IMPORT_LINE}\n\`\`\`\n`), false);
  assert.equal(hasManualImport(`~~~md\n${IMPORT_LINE}\n~~~\n`), false);
  assert.equal(hasManualImport('See `@AGENTS.md` for rules.\n'), false);
  assert.equal(hasManualImport('Read @AGENTS.md first.\n'), false, 'inline prose does not count: adding the block is the safe side');
  assert.equal(hasManualImport(`\`\`\`\`\n\`\`\`\n${IMPORT_LINE}\n\`\`\`\`\n`), false, 'a shorter fence does not close a longer one');
  assert.equal(hasManualImport(`\`\`\`\n\`\`\`js\n${IMPORT_LINE}\n\`\`\`\n`), false, 'a fence with info text does not close');
  assert.equal(hasManualImport(`Mail me${IMPORT_LINE}\n`), false);
  assert.equal(hasManualImport(`\`\`\`\ncode\n\`\`\`\n${IMPORT_LINE}\n`), true, 'after a closed fence');
  assert.equal(hasManualImport(`${IMPORT_LINE}x\n`), false);
  assert.equal(hasManualImport(`<!-- ${IMPORT_LINE} -->\n`), false, 'a comment is stripped by Claude Code');
  assert.equal(hasManualImport(`<!--\nold notes\n${IMPORT_LINE}\n-->\n`), false, 'a multi-line comment too');
  assert.equal(hasManualImport(`<!-- note --> ${IMPORT_LINE}\n`), true, 'after a closed comment, alone on its line, it counts');
  assert.equal(hasManualImport(`<!--\n\`\`\`\n-->\n${IMPORT_LINE}\n`), true, 'a fence inside a comment opens nothing');
});
