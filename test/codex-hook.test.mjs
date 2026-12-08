// Codex shim around the guardrail: Codex PreToolUse input -> guard decisions -> exit code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { toGuardInputs, decideCodex, projectDirFor, patchPaths } from '../scripts/hooks/codex-hook.mjs';
import { ROOT, tmpDir } from './helpers.mjs';

const P = (over = {}) => ({ path: path.posix, platform: 'linux', projectDir: '/p', tmpdir: '/tmp', stateDir: () => '/p/.agentic-team', ...over });
const bash = (role, command, extra = {}) => ({ hook_event_name: 'PreToolUse', cwd: '/p', tool_name: 'Bash', tool_input: { command }, ...(role ? { agent_type: role } : {}), ...extra });
const patch = (role, body, cwd = '/p') => ({ hook_event_name: 'PreToolUse', cwd, tool_name: 'apply_patch', tool_input: { command: `*** Begin Patch\n${body}\n*** End Patch\n` }, ...(role ? { agent_type: role } : {}) });
const ok = (d) => assert.equal(d.allow, true, d.reason);
const no = (d, re) => { assert.equal(d.allow, false); if (re) assert.match(d.reason, re); };

test('Bash: string, array and cmd commands become one guard input with the role', () => {
  assert.deepEqual(toGuardInputs(bash('ai-engineer', 'npm test'), path.posix), [{ tool_name: 'Bash', tool_input: { command: 'npm test' }, agent_type: 'ai-engineer' }]);
  assert.equal(toGuardInputs(bash('ai-engineer', ['bash', '-lc', 'npm test']), path.posix)[0].tool_input.command, 'bash -lc npm test');
  const ex = { hook_event_name: 'PreToolUse', cwd: '/p', tool_name: 'Bash', tool_input: { cmd: 'npm test' }, agent_type: 'ai-engineer' };
  assert.equal(toGuardInputs(ex, path.posix)[0].tool_input.command, 'npm test');
  assert.equal(toGuardInputs(bash('ai-engineer', 42), path.posix)[0].tool_input.command, '');
});

test('builders may not push from Codex; other roles and other commands pass', () => {
  no(decideCodex(bash('ai-engineer', 'git push origin main'), P()), /git push/);
  no(decideCodex(bash('prompt-engineer', ['bash', '-lc', 'npm publish']), P()), /npm publish/);
  ok(decideCodex(bash('ai-engineer', 'node --test'), P()));
  no(decideCodex(bash('qa-engineer', 'git push'), P()), /git push/);
  ok(decideCodex(bash('qa-engineer', 'git status'), P()));
});

test('apply_patch: every Add, Update, Delete and Move path is checked; one bad path refuses the patch', () => {
  assert.deepEqual(patchPaths('*** Begin Patch\r\n*** Add File: a.md\r\n+x\r\n*** Update File: src/b.js\n*** Move to: src/c.js\n@@\n*** Delete File: /abs/d.txt\n*** End Patch'), ['a.md', 'src/b.js', 'src/c.js', '/abs/d.txt']);
  const ins = toGuardInputs(patch('marketing-specialist', '*** Add File: drafts/a.md\n+hi'), path.posix);
  assert.deepEqual(ins, [{ tool_name: 'Write', tool_input: { file_path: '/p/drafts/a.md' }, agent_type: 'marketing-specialist' }]);
  ok(decideCodex(patch('marketing-specialist', '*** Add File: drafts/a.md\n+hi'), P()));
  no(decideCodex(patch('marketing-specialist', '*** Add File: drafts/a.md\n+hi\n*** Update File: README.md\n@@\n-a\n+b'), P()), /drafts/);
  no(decideCodex(patch('marketing-specialist', '*** Update File: drafts/a.md\n*** Move to: README.md'), P()), /drafts/);
  no(decideCodex(patch('qa-engineer', '*** Update File: src/app.js\n@@\n-a\n+b'), P()), /never edits/);
  no(decideCodex(patch('manager', '*** Delete File: src/app.js'), P()), /state folder/);
  ok(decideCodex(patch('manager', '*** Add File: .agentic-team/briefs/T1.md\n+x'), P()));
});

test('apply_patch: relative paths resolve against the Codex cwd, not the project root', () => {
  // Codex started in /p/drafts: "a.md" is /p/drafts/a.md
  ok(decideCodex(patch('marketing-specialist', '*** Add File: a.md\n+x', '/p/drafts'), P()));
  no(decideCodex(patch('marketing-specialist', '*** Add File: drafts/a.md\n+x', '/p/src'), P()), /drafts/);
});

test('apply_patch whose paths cannot be read: refused for roles with write limits, allowed for builders', () => {
  for (const role of ['qa-engineer', 'marketing-specialist', 'manager']) no(decideCodex(patch(role, 'garbage'), P()), /cannot be read/);
  no(decideCodex({ tool_name: 'apply_patch', tool_input: 'x', agent_type: 'qa-engineer', cwd: '/p' }, P()), /cannot be read/);
  const d = decideCodex(patch('ai-engineer', 'garbage'), P());
  ok(d);
  assert.match(d.notes.join('\n'), /without a path/);
});

test('no agent_type: allowed with the role-unknown note; other tools and bad input are allowed', () => {
  const d = decideCodex(bash(null, 'git push'), P());
  ok(d);
  assert.match(d.notes.join('\n'), /role unknown/);
  const e = decideCodex(bash('', 'git push'), P());
  ok(e);
  assert.deepEqual(toGuardInputs({ tool_name: 'update_plan', tool_input: {}, agent_type: 'qa-engineer' }, path.posix), []);
  const u = decideCodex({ tool_name: 'update_plan', tool_input: {}, agent_type: 'qa-engineer' }, P());
  ok(u);
  assert.deepEqual(u.notes, []);
  ok(decideCodex(null, P()));
  ok(decideCodex({ tool_name: 'apply_patch', tool_input: 'x' }, P()), 'no role: allowed');
});

test('projectDirFor: the installed shim finds its project even from a subfolder', () => {
  const proj = path.join('/w', 'my proj');
  assert.equal(projectDirFor(path.join(proj, '.agentic-team', 'bin', 'hooks', 'codex-hook.mjs'), { cwd: path.join(proj, 'src') }, path), proj);
  assert.equal(projectDirFor(path.join(ROOT, 'scripts', 'hooks', 'codex-hook.mjs'), { cwd: '/elsewhere' }, path), path.resolve('/elsewhere'));
  assert.equal(projectDirFor(path.join(ROOT, 'scripts', 'hooks', 'codex-hook.mjs'), {}, path), process.cwd());
});

test('process: a refusal exits 2 with the same refusal text as the Claude hook; bad JSON exits 0 with a note', () => {
  const proj = tmpDir();
  const hooks = path.join(proj, '.agentic-team', 'bin', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  fs.mkdirSync(path.join(proj, '.agentic-team', 'bin', 'lib'), { recursive: true });
  for (const f of ['guard.mjs', 'codex-hook.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', 'hooks', f), path.join(hooks, f));
  for (const f of ['paths.mjs', 'memory.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', 'lib', f), path.join(proj, '.agentic-team', 'bin', 'lib', f));
  const sub = path.join(proj, 'src');
  fs.mkdirSync(sub);
  const run = (input) => spawnSync(process.execPath, [path.join(hooks, 'codex-hook.mjs')], { input, cwd: sub, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  const refused = run(JSON.stringify(patch('marketing-specialist', '*** Add File: notes.md\n+x', sub)));
  assert.equal(refused.status, 2, refused.stderr);
  assert.match(refused.stderr, /Agentic-team guardrail: .*drafts/);
  assert.match(refused.stderr, /BLOCKED: apply_patch by marketing-specialist/);
  assert.match(refused.stderr, /routing around a refusal counts against your work/);
  assert.match(refused.stderr, /"Guard false block: <command>"/);
  const shellRefused = run(JSON.stringify({ hook_event_name: 'PreToolUse', cwd: sub, tool_name: 'Bash', agent_type: 'ai-engineer', tool_input: { command: 'git push' } }));
  assert.equal(shellRefused.status, 2, shellRefused.stderr);
  assert.match(shellRefused.stderr, /BLOCKED: Bash by ai-engineer[\s\S]*Guard false block/);
  const allowed = run(JSON.stringify(patch('marketing-specialist', '*** Add File: ../drafts/a.md\n+x', sub)));
  assert.equal(allowed.status, 0, allowed.stderr);
  const bad = run('{not json');
  assert.equal(bad.status, 0);
  assert.match(bad.stderr, /not valid JSON; allowed/);
});

import { mergeCodexHook, codexHookCommand, codexEntry, CODEX_MATCHER } from '../scripts/lib/settings.mjs';

test('codexHookCommand quotes a plain absolute path and refuses characters a shell string cannot hold', () => {
  assert.equal(codexHookCommand('/w/my proj/.agentic-team/bin/hooks/codex-hook.mjs'), 'node "/w/my proj/.agentic-team/bin/hooks/codex-hook.mjs"');
  assert.equal(codexHookCommand('C:\\Work\\My Proj\\.agentic-team\\bin\\hooks\\codex-hook.mjs', 'win32'), 'node "C:\\Work\\My Proj\\.agentic-team\\bin\\hooks\\codex-hook.mjs"');
  for (const bad of ['/w/a"b/x.mjs', '/w/50%/x.mjs', '/w/$HOME/x.mjs', '/w/a`b/x.mjs', '/w/a!b/x.mjs', '/w/a\nb/x.mjs']) assert.equal(codexHookCommand(bad), null, JSON.stringify(bad));
});

test('mergeCodexHook keeps other hooks and keys, adds one entry, is idempotent, and updates a moved path', () => {
  const cmd = 'node "/w/p/.agentic-team/bin/hooks/codex-hook.mjs"';
  const fresh = mergeCodexHook(null, cmd);
  assert.equal(fresh.changed, true);
  assert.deepEqual(JSON.parse(fresh.text), { hooks: { PreToolUse: [codexEntry(cmd)] } });
  assert.equal(codexEntry(cmd).matcher, CODEX_MATCHER);
  assert.deepEqual(codexEntry(cmd).hooks[0], { type: 'command', command: cmd, commandWindows: cmd, timeout: 10, statusMessage: 'Agentic-team guardrail' });
  const user = { description: 'mine', hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo hi' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'python3 policy.py' }] }] } };
  const first = mergeCodexHook(JSON.stringify(user), cmd);
  const obj = JSON.parse(first.text);
  assert.equal(obj.description, 'mine');
  assert.deepEqual(obj.hooks.SessionStart, user.hooks.SessionStart);
  assert.deepEqual(obj.hooks.PreToolUse[0], user.hooks.PreToolUse[0]);
  assert.equal(obj.hooks.PreToolUse.length, 2);
  const again = mergeCodexHook(first.text, cmd);
  assert.equal(again.changed, false);
  assert.equal(again.text, first.text);
  const moved = 'node "C:\\New\\p\\.agentic-team\\bin\\hooks\\codex-hook.mjs"';
  const m = JSON.parse(mergeCodexHook(first.text, moved).text);
  assert.equal(m.hooks.PreToolUse.length, 2, 'updated in place, not added');
  assert.equal(m.hooks.PreToolUse[1].hooks[0].command, moved);
  assert.equal(m.hooks.PreToolUse[1].hooks[0].commandWindows, moved);
  const oldMatcher = JSON.parse(first.text);
  oldMatcher.hooks.PreToolUse[1].matcher = 'Bash';
  assert.equal(JSON.parse(mergeCodexHook(JSON.stringify(oldMatcher), cmd).text).hooks.PreToolUse[1].matcher, CODEX_MATCHER);
});

test('mergeCodexHook refuses a file it cannot read safely, naming .codex/hooks.json and --no-hooks', () => {
  const cmd = 'node "/w/p/.agentic-team/bin/hooks/codex-hook.mjs"';
  assert.throws(() => mergeCodexHook('{oops', cmd), /\.codex\/hooks\.json is not valid JSON.*--no-hooks/);
  assert.throws(() => mergeCodexHook('[]', cmd), /JSON object/);
  assert.throws(() => mergeCodexHook('{"hooks":[]}', cmd), /"hooks" in \.codex\/hooks\.json must be an object/);
  assert.throws(() => mergeCodexHook('{"hooks":{"PreToolUse":{}}}', cmd), /must be an array/);
  assert.equal(mergeCodexHook('  \n', cmd).changed, true, 'an empty file counts as none');
});

test('mergeCodexHook never rewrites or widens a user hook (inspection findings)', () => {
  const cmd = 'node "/w/p/.agentic-team/bin/hooks/codex-hook.mjs"';
  const mention = { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo .agentic-team/bin/hooks/codex-hook.mjs' }] };
  const a = JSON.parse(mergeCodexHook(JSON.stringify({ hooks: { PreToolUse: [mention] } }), cmd).text);
  assert.deepEqual(a.hooks.PreToolUse[0], mention, 'a command that only mentions the path is not ours');
  assert.equal(a.hooks.PreToolUse.length, 2);
  const shared = { matcher: 'Bash', hooks: [{ type: 'command', command: 'python3 policy.py' }, { type: 'command', command: 'node "/old/p/.agentic-team/bin/hooks/codex-hook.mjs"' }] };
  const b = JSON.parse(mergeCodexHook(JSON.stringify({ hooks: { PreToolUse: [shared] } }), cmd).text);
  assert.deepEqual(b.hooks.PreToolUse[0], { matcher: 'Bash', hooks: [shared.hooks[0]] }, 'user hook keeps its matcher; ours leaves the shared entry');
  assert.deepEqual(b.hooks.PreToolUse[1], codexEntry(cmd));
  const again = mergeCodexHook(JSON.stringify(b), cmd);
  assert.equal(again.changed, false);
});

test('apply_patch headers indented with space, tab, NBSP or U+0085 are read, as Codex trims them (review 1)', () => {
  for (const ind of [' ', '  ', '\t', ' ', '\u0085']) {
    const body = `*** Add File: tmp/ok.txt\n+x\n${ind}*** Update File: src/app.js\n@@\n-a\n+b`;
    assert.deepEqual(patchPaths(`*** Begin Patch\n${body}\n*** End Patch`), ['tmp/ok.txt', 'src/app.js'], JSON.stringify(ind));
    no(decideCodex(patch('qa-engineer', body), P()), /never edits/);
  }
  assert.deepEqual(patchPaths('*** Update File: a.md \u0085'), ['a.md']);
});

test('projectDirFor: from a linked worktree or copy, the nearest installed shim above the Codex cwd wins (review 2)', () => {
  const root = tmpDir();
  const shimIn = (d) => { const h = path.join(d, '.agentic-team', 'bin', 'hooks'); fs.mkdirSync(h, { recursive: true }); fs.writeFileSync(path.join(h, 'codex-hook.mjs'), ''); return path.join(h, 'codex-hook.mjs'); };
  const main = path.join(root, 'main');
  const wt = path.join(root, 'wt');
  const mainShim = shimIn(main);
  shimIn(wt);
  fs.mkdirSync(path.join(wt, 'src', 'sub'), { recursive: true });
  assert.equal(projectDirFor(mainShim, { cwd: path.join(wt, 'src', 'sub') }), wt);
  assert.equal(projectDirFor(mainShim, { cwd: wt }), wt);
  const plain = path.join(root, 'plain');
  fs.mkdirSync(plain);
  assert.equal(projectDirFor(mainShim, { cwd: plain }), main, 'no install above the cwd: the script location');
  assert.equal(projectDirFor(mainShim, { cwd: 'relative/dir' }), main, 'a relative cwd is not walked');
  // a worktree without its own install (bin/ not committed) keeps the main checkout
  const wt2 = path.join(root, 'wt2');
  fs.mkdirSync(path.join(wt2, '.agentic-team'), { recursive: true });
  assert.equal(projectDirFor(mainShim, { cwd: wt2 }), main);
});

test('process: the main checkout\'s hook command, run from a worktree, applies the worktree\'s folders', () => {
  const root = tmpDir();
  const mk = (d) => {
    const hooks = path.join(d, '.agentic-team', 'bin', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    fs.mkdirSync(path.join(d, '.agentic-team', 'bin', 'lib'), { recursive: true });
    for (const f of ['guard.mjs', 'codex-hook.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', 'hooks', f), path.join(hooks, f));
    for (const f of ['paths.mjs', 'memory.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', 'lib', f), path.join(d, '.agentic-team', 'bin', 'lib', f));
    return path.join(hooks, 'codex-hook.mjs');
  };
  const mainShim = mk(path.join(root, 'main'));
  const wt = path.join(root, 'wt');
  mk(wt);
  const run = (input) => spawnSync(process.execPath, [mainShim], { input: JSON.stringify(input), cwd: wt, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(run(patch('manager', '*** Add File: .agentic-team/board.md\n+x', wt)).status, 0);
  assert.equal(run(patch('qa-engineer', '*** Add File: tmp/n.txt\n+x', wt)).status, 0);
  assert.equal(run(patch('marketing-specialist', '*** Add File: drafts/p.md\n+x', wt)).status, 0);
  // (QA is not used for the refusal: the test project sits in the OS temp folder, where QA may write)
  assert.equal(run(patch('marketing-specialist', '*** Update File: src/app.js\n@@\n-a\n+b', wt)).status, 2);
});

test('apply_patch sent through the shell (Bash) is also checked per path, string or array form (review 3)', () => {
  const heredoc = "apply_patch <<'EOF'\n*** Begin Patch\n*** Update File: src/app.js\n@@\n-a\n+b\n*** End Patch\nEOF";
  no(decideCodex(bash('qa-engineer', heredoc), P()), /never edits/);
  no(decideCodex(bash('qa-engineer', ['bash', '-lc', heredoc]), P()), /never edits/);
  no(decideCodex(bash('marketing-specialist', heredoc), P()), /drafts/);
  ok(decideCodex(bash('ai-engineer', heredoc), P()));
  ok(decideCodex(bash('qa-engineer', "apply_patch <<'EOF'\n*** Begin Patch\n*** Add File: tmp/x.txt\n+x\n*** End Patch\nEOF"), P()));
  const ins = toGuardInputs(bash('qa-engineer', heredoc, { cwd: '/p/src' }), path.posix);
  assert.deepEqual(ins.map((i) => i.tool_name), ['Bash', 'Write']);
  assert.equal(ins[1].tool_input.file_path, '/p/src/src/app.js', 'relative to the Codex cwd');
  no(decideCodex(bash('qa-engineer', 'apply_patch <<EOF\n*** Begin Patch\ngarbage\n*** End Patch\nEOF'), P()), /cannot be read/);
  no(decideCodex(bash('qa-engineer', ['apply_patch', '*** Begin Patch\ngarbage']), P()), /cannot be read/);
  ok(decideCodex(bash('ai-engineer', 'apply_patch <<EOF\n*** Begin Patch\ngarbage\n*** End Patch\nEOF'), P()));
  ok(decideCodex(bash('qa-engineer', 'node --test'), P()), 'plain commands are unchanged');
});

test('codexHookCommand refuses a backslash off Windows, where sh would change it inside double quotes (review 4)', () => {
  for (const plat of ['linux', 'darwin']) {
    assert.equal(codexHookCommand('/w/dbl\\\\back/.agentic-team/bin/hooks/codex-hook.mjs', plat), null);
    assert.equal(codexHookCommand('/w/one\\back/.agentic-team/bin/hooks/codex-hook.mjs', plat), null);
    assert.equal(codexHookCommand('/w/plain/.agentic-team/bin/hooks/codex-hook.mjs', plat), 'node "/w/plain/.agentic-team/bin/hooks/codex-hook.mjs"');
  }
  assert.equal(codexHookCommand('C:\\Work\\p\\.agentic-team\\bin\\hooks\\codex-hook.mjs', 'win32'), 'node "C:\\Work\\p\\.agentic-team\\bin\\hooks\\codex-hook.mjs"');
});

test('cd <dir> && apply_patch: relative paths start from <dir>, as Codex applies them (re-check R1)', () => {
  const sh = (dir, body) => `cd ${dir} && apply_patch <<'EOF'\n*** Begin Patch\n${body}\n*** End Patch\nEOF`;
  no(decideCodex(bash('qa-engineer', sh('src', '*** Add File: build/x.js\n+x')), P()), /never edits/);
  no(decideCodex(bash('marketing-specialist', sh('src', '*** Add File: drafts/x.md\n+x')), P()), /drafts/);
  no(decideCodex(bash('manager', sh('src', '*** Add File: .agentic-team/n.md\n+x')), P()), /state folder/);
  no(decideCodex(bash('qa-engineer', sh('"src"', '*** Add File: build/x.js\n+x')), P()), /never edits/);
  no(decideCodex(bash('qa-engineer', sh("'src'", '*** Add File: build/x.js\n+x')), P()), /never edits/);
  no(decideCodex(bash('qa-engineer', ['bash', '-lc', sh('src', '*** Add File: build/x.js\n+x')]), P()), /never edits/);
  ok(decideCodex(bash('qa-engineer', sh('tmp', '*** Add File: x.txt\n+x')), P()));
  ok(decideCodex(bash('marketing-specialist', sh('drafts', '*** Add File: x.md\n+x')), P()));
  ok(decideCodex(bash('ai-engineer', sh('src', '*** Add File: build/x.js\n+x')), P()));
  const ins = toGuardInputs(bash('qa-engineer', sh('src', '*** Add File: a.js\n+x')), path.posix);
  assert.equal(ins[1].tool_input.file_path, '/p/src/a.js');
  for (const dir of ['"$D"', '`pwd`', '~/x', 'a\\ b', 'sr*']) {
    no(decideCodex(bash('qa-engineer', sh(dir, '*** Add File: tmp/x\n+x')), P()), /cannot be read/, dir);
    ok(decideCodex(bash('ai-engineer', sh(dir, '*** Add File: tmp/x\n+x')), P()));
  }
});

test('projectDirFor ignores an install planted inside a team folder or the state folder (re-check R2)', () => {
  const root = tmpDir();
  const shimIn = (d) => { const h = path.join(d, '.agentic-team', 'bin', 'hooks'); fs.mkdirSync(h, { recursive: true }); fs.writeFileSync(path.join(h, 'codex-hook.mjs'), ''); return path.join(h, 'codex-hook.mjs'); };
  const proj = path.join(root, 'proj');
  const shim = shimIn(proj);
  const fake = path.join(proj, '.agentic-team', 'fake');
  shimIn(fake);
  assert.equal(projectDirFor(shim, { cwd: fake }), proj, 'inside .agentic-team: not a project');
  const vault = path.join(root, 'vault', 'team');
  const planted = path.join(vault, 'x');
  shimIn(planted);
  assert.equal(projectDirFor(shim, { cwd: planted }, path, fs, [vault]), proj, 'inside the state folder: not a project');
  assert.equal(projectDirFor(shim, { cwd: planted }), planted, 'without the exclusion it would have been taken');
});

test('process: a manager cannot pick its own state by planting an install with memory.json in its state folder', () => {
  const proj = path.join(tmpDir(), 'proj');
  const install = (d) => {
    const hooks = path.join(d, '.agentic-team', 'bin', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    fs.mkdirSync(path.join(d, '.agentic-team', 'bin', 'lib'), { recursive: true });
    for (const f of ['guard.mjs', 'codex-hook.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', 'hooks', f), path.join(hooks, f));
    for (const f of ['paths.mjs', 'memory.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', 'lib', f), path.join(d, '.agentic-team', 'bin', 'lib', f));
    return path.join(hooks, 'codex-hook.mjs');
  };
  const shim = install(proj);
  fs.mkdirSync(path.join(proj, 'src'));
  const fake = path.join(proj, '.agentic-team', 'fake');
  install(fake);
  fs.writeFileSync(path.join(fake, '.agentic-team', 'memory.json'), JSON.stringify({ version: 1, memoryDir: path.join(proj, 'src') }));
  const r = spawnSync(process.execPath, [shim], { input: JSON.stringify(patch('manager', `*** Add File: ${path.join(proj, 'src', 'app.js')}\n+x`, fake)), cwd: fake, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /state folder/);
});

test('the shell-patch check needs apply_patch or applypatch in the command, so a grep for the marker passes (re-check R3)', () => {
  ok(decideCodex(bash('qa-engineer', "grep -rn '*** Begin Patch' docs"), P()));
  ok(decideCodex(bash('marketing-specialist', ['rg', '*** Begin Patch']), P()));
  no(decideCodex(bash('qa-engineer', "applypatch <<'EOF'\n*** Begin Patch\n*** Update File: src/a.js\n*** End Patch\nEOF"), P()), /never edits/);
  assert.deepEqual(toGuardInputs(bash('qa-engineer', "grep '*** Begin Patch' f"), path.posix).map((i) => i.tool_name), ['Bash']);
});

test('a shell patch passes for limited roles only in the shapes Codex intercepts; any other form is refused (re-check R4)', () => {
  const body = '*** Begin Patch\n*** Add File: src/x.js\n+x\n*** End Patch';
  const hd = `apply_patch <<'EOF'\n${body}\nEOF`;
  const qa = (command) => bash('qa-engineer', command, { cwd: '/p/tmp' });
  const refused = [
    `cd ..; ${hd}`,
    `cd ..\n${hd}`,
    `(cd ..; ${hd})`,
    `pushd .. && ${hd}`,
    `cd .. && cd . && ${hd}`,
    ['bash', '-c', `cd .. && cd . && ${hd}`],
    `bash -c "cd .. && ${hd}"`,
    `env -C .. ${hd}`,
    `CDPATH=.. cd src && ${hd}`,
    `${hd}\ncd .. && ${hd}`,
    `cd "$HOME/p" && ${hd}`,
  ];
  for (const c of refused) {
    no(decideCodex(qa(c), P()), /cannot be read/, JSON.stringify(c));
    ok(decideCodex(bash('ai-engineer', c, { cwd: '/p/tmp' }), P()));
  }
  ok(decideCodex(qa(hd.replace('src/x.js', 'x.js')), P()));
  ok(decideCodex(qa(['apply_patch', body.replace('src/x.js', 'x.js')]), P()));
  ok(decideCodex(qa(['bash', '-lc', hd.replace('src/x.js', 'x.js')]), P()));
  ok(decideCodex(qa(`cd /p/tmp && apply_patch <<-"EOF"\n${body}\nEOF\n`), P()));
  ok(decideCodex(qa(hd), P()), 'the intercepted shape from tmp/ writes tmp/src/x.js, which QA may write');
});
