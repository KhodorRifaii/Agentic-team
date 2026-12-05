import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseAgent, serializeAgent, splitTools, FrontmatterError } from '../scripts/lib/frontmatter.mjs';
import { ROOT } from './helpers.mjs';

const roster = JSON.parse(fs.readFileSync(path.join(ROOT, 'roster.json'), 'utf8'));
const roleText = (r) => fs.readFileSync(path.join(ROOT, 'agents', r, 'agent.md'), 'utf8');

test('frontmatter: all five roles round-trip byte for byte', () => {
  assert.equal(roster.agents.length, 5);
  for (const { name } of roster.agents) {
    const text = roleText(name);
    assert.equal(serializeAgent(parseAgent(text)), text, name);
  }
});

test('frontmatter: parsed values match roster.json and the agent file', () => {
  for (const a of roster.agents) {
    const p = parseAgent(roleText(a.name));
    assert.equal(p.data.name, a.name);
    assert.deepEqual(p.data.tools, a.tools, a.name);
    assert.ok(p.data.description.includes('Use when'), a.name);
    assert.ok(p.data.model, a.name);
    assert.ok(p.body.includes('## Job'), a.name);
    assert.ok(!p.body.startsWith('---'), a.name);
  }
  const qa = parseAgent(roleText('qa-engineer')).data;
  assert.equal(qa.model, 'opus');
  assert.equal(qa.effort, 'high');
  assert.equal(qa.maxTurns, '40');
  const mgr = parseAgent(roleText('manager')).data;
  assert.equal(mgr.effort, undefined);
  assert.equal(mgr.maxTurns, undefined);
});

test('frontmatter: splitTools keeps Agent(a, b) as one token and refuses unbalanced parentheses', () => {
  assert.deepEqual(splitTools('Agent(a, b), Read,Write , Skill'), ['Agent(a, b)', 'Read', 'Write', 'Skill']);
  assert.deepEqual(splitTools(''), []);
  assert.throws(() => splitTools('Agent(a, b, Read'), FrontmatterError);
  assert.throws(() => splitTools('Read), Write'), FrontmatterError);
});

test('frontmatter: CRLF files parse and round-trip with CRLF kept', () => {
  const text = roleText('qa-engineer').replace(/\n/g, '\r\n');
  const p = parseAgent(text);
  assert.equal(p.eol, '\r\n');
  assert.equal(p.data.name, 'qa-engineer');
  assert.ok(!p.body.includes('\r'), 'body is normalised to LF');
  assert.equal(serializeAgent(p), text);
});

test('frontmatter: quoted values are unquoted in data, kept raw for round-trip', () => {
  const text = '---\nname: "x-role"\ndescription: \'Use when: things.\'\ntools: Read\nmodel: inherit\n---\nBody\n';
  const p = parseAgent(text);
  assert.equal(p.data.name, 'x-role');
  assert.equal(p.data.description, 'Use when: things.');
  assert.equal(serializeAgent(p), text);
});

test('frontmatter: malformed files throw FrontmatterError', () => {
  const bad = [
    ['no opening line', 'name: x\n---\nbody\n'],
    ['no closing line', '---\nname: x\ndescription: y\n'],
    ['not key: value', '---\nname: x\n  - nested\n---\nbody\n'],
    ['duplicate key', '---\nname: x\nname: y\n---\nbody\n'],
    ['missing name', '---\ndescription: y\n---\nbody\n'],
    ['empty input', ''],
  ];
  for (const [label, text] of bad) assert.throws(() => parseAgent(text), FrontmatterError, label);
});

test('frontmatter: object-prototype names are plain keys, not duplicates', () => {
  const p = parseAgent('---\nname: x\nconstructor: y\ntoString: z\n---\n');
  assert.equal(p.data.constructor, 'y');
  assert.equal(p.data.toString, 'z');
  assert.equal(serializeAgent(p), '---\nname: x\nconstructor: y\ntoString: z\n---\n');
  assert.throws(() => parseAgent('---\nname: x\n__proto__: z\n---\n'), FrontmatterError, 'a key must start with a letter');
});
