import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseAgent } from '../scripts/lib/frontmatter.mjs';
import { generate, codex, antigravity, tomlBasic, tomlMultiline, yamlString, ANTIGRAVITY_TOOLS, PREAMBLE, CODEX_PREAMBLE, AdapterError } from '../scripts/lib/adapters.mjs';
import { cli } from '../scripts/adapters.mjs';
import { ROOT } from './helpers.mjs';

const D = path.join(ROOT, 'test', 'data');
const fixture = (n) => parseAgent(fs.readFileSync(path.join(D, 'adapters', `${n}.md`), 'utf8'));
const golden = (tool, file) => fs.readFileSync(path.join(D, 'golden', tool, file), 'utf8');
const roles = JSON.parse(fs.readFileSync(path.join(ROOT, 'roster.json'), 'utf8')).agents.map((a) => a.name);
const role = (r) => parseAgent(fs.readFileSync(path.join(ROOT, 'agents', r, 'agent.md'), 'utf8'));

// A test-only reader for the TOML subset the Codex adapter writes: comments, a [features]
// table, key = "basic", key = '''literal''', key = """basic""", key = true|false.
function readToml(text) {
  const out = {};
  let table = out;
  const lines = text.split('\n');
  const basic = (s) => JSON.parse(`"${s.replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l === '' || l.startsWith('#')) continue;
    const t = l.match(/^\[([a-z_]+)\]$/);
    if (t) { table = out[t[1]] = {}; continue; }
    const m = l.match(/^([a-z_]+) = (.*)$/);
    assert.ok(m, `unexpected TOML line ${i + 1}: ${l}`);
    const [, k, v] = m;
    assert.ok(!(k in table), `duplicate key ${k}`);
    if (v === "'''" || v === '"""') {
      const end = lines.findIndex((x, j) => j > i && x.endsWith(v));
      assert.ok(end > i, `unclosed ${v}`);
      const raw = [...lines.slice(i + 1, end), lines[end].slice(0, -3)].join('\n');
      table[k] = v === "'''" ? raw : basic(raw);
      i = end;
    } else if (v === 'true' || v === 'false') table[k] = v === 'true';
    else { assert.ok(/^"(?:[^"\\]|\\.)*"$/.test(v), `bad basic string: ${v}`); table[k] = basic(v.slice(1, -1)); }
  }
  return out;
}

test('adapters: golden files for the two fixture roles, per tool', () => {
  for (const f of ['builder', 'lead']) {
    assert.equal(codex(fixture(f)).text, golden('codex', `${f}.toml`), `codex ${f}`);
    assert.equal(antigravity(fixture(f)).text, golden('antigravity', `${f}.md`), `antigravity ${f}`);
  }
});

test('adapters: codex output reads back with the same name, description, effort and body', () => {
  for (const r of [...roles.map(role), fixture('builder'), fixture('lead')]) {
    const g = codex(r);
    assert.equal(g.path, `.codex/agents/${r.data.name}.toml`);
    const t = readToml(g.text);
    assert.equal(t.name, r.data.name);
    assert.equal(t.description, r.data.description);
    assert.equal(t.model_reasoning_effort, r.data.effort, r.data.name);
    assert.ok(!('model' in t), 'no model: Claude aliases do not map');
    assert.ok(t.developer_instructions.startsWith(CODEX_PREAMBLE), r.data.name);
    assert.ok(t.developer_instructions.endsWith(r.body.replace(/^\n+/, '')), r.data.name);
    const shell = r.data.tools.some((x) => x === 'Bash' || x === 'PowerShell');
    assert.deepEqual(t.features, shell ? undefined : { shell_tool: false }, r.data.name);
    assert.match(g.text.split('\n')[1], /^# LIMITS: no per-agent tool list in Codex/);
    if (r.data.maxTurns) assert.ok(g.text.includes(`maxTurns ${r.data.maxTurns} dropped`));
  }
  assert.ok(codex(role('manager')).text.includes('the Agent(...) allow-list and SendMessage are dropped'));
  assert.ok(codex(role('qa-engineer')).text.includes('model "opus" not mapped'));
});

test('adapters: TOML strings survive quotes, backslashes, control characters and \'\'\' in the body', () => {
  assert.equal(tomlBasic('a "b" \\ c\td\ne\u0001'), '"a \\"b\\" \\\\ c\\td\\ne\\u0001"');
  assert.equal(readToml(`k = ${tomlBasic('x "y" \\z \u0007')}`).k, 'x "y" \\z \u0007');
  const hard = "line one\nhas ''' three quotes and \"\"\" too\nand a back\\slash\tand a \u0001\n";
  assert.ok(tomlMultiline(hard).startsWith('"""'));
  assert.equal(readToml(`k = ${tomlMultiline(hard)}`).k, hard);
  assert.ok(tomlMultiline('plain\\path\n').startsWith("'''"), 'a literal string keeps backslashes as they are');
  assert.equal(readToml(`k = ${tomlMultiline('ends with a quote\'')}`).k, 'ends with a quote\'');
  assert.equal(readToml(`k = ${tomlMultiline('crlf\r\nbody\r\n')}`).k, 'crlf\nbody\n');
  const a = fixture('builder');
  a.body = "Body with ''' inside\n";
  assert.equal(readToml(codex(a).text).developer_instructions, `${CODEX_PREAMBLE}\n\n${a.body}`);
});

test('adapters: antigravity uses only documented tool names; opus becomes pro; the manager is main-agent only', () => {
  const documented = new Set([...Object.values(ANTIGRAVITY_TOOLS), 'invoke_subagent']);
  for (const r of roles.map(role)) {
    const g = antigravity(r);
    assert.equal(g.path, `.agents/agents/${r.data.name}.md`);
    const fm = g.text.split('\n---\n')[0].split('\n');
    assert.equal(fm[0], '---');
    assert.equal(fm[1], `name: ${r.data.name}`);
    assert.equal(JSON.parse(fm[2].slice('description: '.length)), r.data.description);
    const tools = fm.filter((l) => l.startsWith('  - ')).map((l) => l.slice(4));
    assert.ok(tools.length > 0 && tools.every((t) => documented.has(t)), `${r.data.name}: ${tools}`);
    assert.equal(new Set(tools).size, tools.length, 'no duplicate (Bash and PowerShell both map to run_command)');
    assert.ok(fm.includes(`model: ${r.data.model === 'opus' ? 'pro' : 'inherit'}`), r.data.name);
    assert.ok(fm.includes(`subagent: ${r.data.name === 'manager' ? 'false' : 'true'}`), r.data.name);
    assert.ok(g.text.endsWith(r.body.replace(/^\n+/, '').replace(/\n*$/, '\n')), r.data.name);
    assert.ok(g.text.includes('LIMITS: '), r.data.name);
  }
  const qa = antigravity(role('qa-engineer')).text;
  assert.ok(!qa.includes('edit_file') && !qa.includes('write_file'), 'QA gets no file-writing tool');
  assert.ok(qa.includes('tools not named on the Antigravity subagents page, so dropped: Grep, Glob, Skill'));
  const mgr = antigravity(role('manager')).text.split('\n---\n')[0];
  assert.ok(mgr.includes('  - invoke_subagent') && mgr.includes('  - send_message'), mgr);
  assert.ok(!antigravity(role('manager')).text.includes('dropped: Agent('), 'Agent(...) is mapped, not dropped');
  assert.ok(antigravity(role('qa-engineer')).text.includes('model: pro'));
});

test('adapters: unknown tool, bad role name or effort, and a role with no description are refused', () => {
  assert.throws(() => generate('cursor', fixture('builder')), AdapterError);
  assert.throws(() => generate('__proto__', fixture('builder')), AdapterError);
  const bad = fixture('builder');
  bad.data.name = 'Bad Name';
  assert.throws(() => codex(bad), AdapterError);
  const eff = fixture('builder');
  eff.data.effort = 'turbo';
  assert.throws(() => codex(eff), AdapterError);
  const nodesc = fixture('lead');
  delete nodesc.data.description;
  assert.throws(() => antigravity(nodesc), AdapterError);
});

test('adapters: YAML description escapes characters YAML reads as line breaks', () => {
  const s = 'a "q" \\ b\u2028c\u2029d\u0085e\u007ff\ufeffg\u0001h é';
  const y = yamlString(s);
  assert.ok(!/[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff]/.test(y), y);
  assert.equal(JSON.parse(y), s, 'still a valid JSON (and YAML) string with the same value');
  const r = fixture('lead');
  r.data.description = s;
  assert.ok(antigravity(r).text.split('\n')[2] === `description: ${y}`);
});

test('adapters: a CRLF role file gives the same output as the LF one', () => {
  const text = fs.readFileSync(path.join(D, 'adapters', 'builder.md'), 'utf8');
  const crlf = parseAgent(text.replace(/\n/g, '\r\n'));
  assert.equal(codex(crlf).text, golden('codex', 'builder.toml'));
  assert.equal(antigravity(crlf).text, golden('antigravity', 'builder.md'));
  assert.ok(!codex(crlf).text.includes('\r'));
});

test('adapters: the preview CLI prints every role, or one, and refuses bad input', () => {
  const o = [];
  const e = [];
  assert.equal(cli(['--tool', 'codex'], { out: (s) => o.push(s), err: (s) => e.push(s) }), 0);
  assert.equal(o.filter((l) => l.startsWith('==> .codex/agents/')).length, roles.length);
  o.length = 0;
  assert.equal(cli(['--tool', 'antigravity', '--role', 'qa-engineer'], { out: (s) => o.push(s), err: (s) => e.push(s) }), 0);
  assert.deepEqual(o.filter((l) => l.startsWith('==> ')), ['==> .agents/agents/qa-engineer.md']);
  assert.equal(cli(['--tool', 'cursor'], { out: () => {}, err: (s) => e.push(s) }), 1);
  assert.equal(cli(['--tool', 'codex', '--role', 'nobody'], { out: () => {}, err: (s) => e.push(s) }), 1);
  assert.equal(cli(['--role', 'qa-engineer'], { out: () => {}, err: (s) => e.push(s) }), 2);
  assert.equal(cli(['--tool'], { out: () => {}, err: (s) => e.push(s) }), 2);
});

test('adapters: other frontmatter keys are named in LIMITS; disallowedTools is applied; a missing tools line is refused', () => {
  const mk = (extra) => parseAgent(`---\nname: x-role\ndescription: Use when testing.\ntools: Read, Write, Bash, PowerShell\nmodel: inherit\n${extra}---\nBody\n`);
  const a = mk('color: blue\nisolation: worktree\nskills: one, two\n');
  for (const g of [codex(a), antigravity(a)]) assert.ok(g.text.includes('Claude-only keys dropped: color, isolation, skills'), g.text.split('\n').slice(0, 12).join('\n'));
  const d = mk('disallowedTools: Bash, PowerShell, Write\n');
  const c = codex(d);
  assert.ok(c.text.endsWith('[features]\nshell_tool = false\n'), 'no shell left after disallowedTools');
  assert.ok(c.text.includes('disallowedTools: Bash, PowerShell, Write'), 'named in LIMITS');
  const ag = antigravity(d).text.split('\n---\n')[0];
  assert.ok(!ag.includes('run_command') && !ag.includes('write_file') && ag.includes('read_file'), ag);
  const half = mk('disallowedTools: Bash\n');
  assert.ok(!codex(half).text.includes('shell_tool'), 'PowerShell is still allowed');
  assert.ok(antigravity(half).text.includes('  - run_command'));
  const none = parseAgent('---\nname: x-role\ndescription: Use when testing.\nmodel: inherit\n---\nBody\n');
  assert.throws(() => codex(none), AdapterError);
  assert.throws(() => antigravity(none), AdapterError);
});

test('adapters: the hook line is true per tool (Codex can have the shim, Antigravity has no hook)', () => {
  assert.match(PREAMBLE, /guardrail hook does not run in this tool/);
  assert.doesNotMatch(CODEX_PREAMBLE, /does not run/);
  assert.match(CODEX_PREAMBLE, /guardrail hook may run here.*UNVERIFIED/);
  assert.match(antigravity(fixture('builder')).text, /guardrail hook does not run in this tool/);
});
