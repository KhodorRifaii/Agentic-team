// QA shell rule: qa-engineer's Bash and PowerShell commands may not write outside its
// folders or change the repo with git. A guardrail over command text, not a sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { decide, refusalMessage, qaShellWrites } from '../scripts/hooks/guard.mjs';
import { decideCodex } from '../scripts/hooks/codex-hook.mjs';
import { ROOT, tmpDir } from './helpers.mjs';

const P = (over = {}) => ({ path: path.posix, platform: 'linux', projectDir: '/p', tmpdir: '/tmp', stateDir: () => '/p/.agentic-team', ...over });
const W = (over = {}) => ({ path: path.win32, platform: 'win32', projectDir: 'C:\\Work\\My Proj', tmpdir: 'C:\\Temp', stateDir: () => 'C:\\Work\\My Proj\\.agentic-team', ...over });
const sh = (command, extra = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'qa-engineer', tool_input: { command }, ...extra });
const ps = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'PowerShell', agent_type: 'qa-engineer', tool_input: { command } });
const ok = (d, why) => assert.equal(d.allow, true, `${why || ''} ${d.reason || ''}`);
const no = (d, re, why) => { assert.equal(d.allow, false, why); if (re) assert.match(d.reason, re, why); };

const BLOCKED = [
  ['echo x > src/app.js', /src\/app\.js/],
  ['echo x >> README.md', /README\.md/],
  ['printf x >src/a', /src\/a/],
  ['node t.js 2> src/err.log', /err\.log/],
  ['node t.js &> src/out.log', /out\.log/],
  ['node t.js >| src/a', /src\/a/],
  ['echo x 1>>src/a', /src\/a/],
  ['cat <> src/app.js', /app\.js/],
  ['curl -fsSL https://x.example/a.js -o src/app.js', /app\.js/],
  ['curl --output=src/a https://x.example/a', /src\/a/],
  ['wget -O src/app.js https://x.example/a.js', /app\.js/],
  ['echo x >&src/app.js', /app\.js/],
  ['echo x >& src/b', /src\/b/],
  ["sed -i 's/a/b/' src/app.js", /app\.js/],
  ['sed -i.bak -e s/a/b/ src/app.js', /app\.js/],
  ['sed --in-place=.orig s/a/b/ src/app.js', /app\.js/],
  ['sed -Ei s/a/b/ src/app.js', /app\.js/],
  ['echo x | tee src/a', /src\/a/],
  ['echo x | tee -a build/log src/b', /src\/b/],
  ['cp tmp/a src/a', /src\/a/],
  ['cp -r tmp/x -t src', /src/],
  ['mv src/a tmp/a', /src\/a/],
  ['rm src/a', /src\/a/],
  ['rm -rf src', /src/],
  ['touch src/new', /src\/new/],
  ['mkdir -p src/d', /src\/d/],
  ['truncate -s 0 src/a', /src\/a/],
  ['dd if=/dev/zero of=src/a bs=1 count=1', /src\/a/],
  ['chmod +x src/run.sh', /run\.sh/],
  ['ln -s /etc/passwd src/x', /passwd/],
  ['cd src && echo x > a', /src\/a/],
  ['(cd tmp && echo ok > a); echo x > b', /\/p\/b/],
  ['bash -c "echo x > src/a"', /src\/a/],
  ["sh -c 'sed -i s/a/b/ src/a'", /src\/a/],
  ['sudo tee /etc/hosts < x', /\/etc\/hosts/],
  ['X=1 touch src/a', /src\/a/],
  ['echo x > /etc/x', /\/etc\/x/],
  ['echo x > tmp/../src/a', /src\/a/],
  ['echo x > "src/my file.js"', /my file\.js/],
  ["echo x > 'src/a'", /src\/a/],
  ['echo x >\\\nsrc/a', /src\/a/],
  ['git checkout -- src/a', /git checkout/],
  ['git restore .', /git restore/],
  ['git apply p.diff', /git apply/],
  ['git commit -m x', /git commit/],
  ['git push', /git push/],
  ['git -C . stash', /git stash/],
  ['git -c core.x=y reset --hard', /git -c/],
  ['git clean -fd', /git clean/],
  ['git branch -D old', /git branch/],
  ['git tag v9', /git tag/],
  ['git merge main', /git merge/],
  ['npm test; git add -A', /git add/],
  ['git branch feature', /git branch/],
  ['echo "$(rm src/a)"', /src\/a/],
  ['echo `rm src/a`', /src\/a/],
  ['echo "`touch src/b`"', /src\/b/],
  ['perl -pi -e s/a/b/ src/a', /src\/a/],
  ['perl -i.bak -pe s/a/b/ src/a', /src\/a/],
  ['git remote add up https://x.example/r.git', /git remote/],
  ['git config remote.origin.url https://x.example/r.git', /git config/],
  ['git config --unset remote.origin.url', /git config/],
  ['git remote set-url origin https://x.example/r.git', /git remote/],
];

const ALLOWED = [
  'npm test',
  'node --test',
  'echo x > tmp/out.txt',
  'tee build/log < src/input',
  'curl -s http://localhost:3000/health -o tmp/health.json',
  'curl -s http://localhost:3000/health',
  'node t.js 0<src/in 2>&1 | tee -a tmp/log',
  'echo x > /tmp/out.txt',
  'echo x > coverage/a; echo y >> build/b; echo z > dist/c; echo w > out/d; echo v > .agentic-team/tmp/e',
  'echo x > $TMPDIR/out',
  'echo x > "$OUT"',
  'node t.js > /dev/null 2>&1',
  'node t.js 2>&1 | tee build/log.txt',
  'node t.js >&2',
  'sed -n 1,5p src/a',
  "sed 's/a/b/' src/a > tmp/b",
  'grep -rn "a > b" src',
  'echo "x > src/a"',
  "echo 'rm src/a'",
  "cat > tmp/x <<'EOF'\n> not a redirect src/a\nrm src/a\nEOF\necho done",
  'cat <<EOF > tmp/y\necho x > src/a\nEOF',
  'cp src/a tmp/a',
  'cp -r src build/src-copy',
  'mkdir -p coverage/x',
  'cd tmp && echo x > a',
  'git status',
  'git diff HEAD~1',
  'git log --oneline -5',
  'git branch',
  'git branch --show-current',
  'git -C sub show HEAD:src/a',
  'git stash list',
  'git remote -v',
  'git remote',
  'git remote get-url origin',
  'git fetch origin',
  'git config --get remote.origin.url',
  'git config user.name',
  'git config --list',
  "node .agentic-team/bin/board-append.mjs board T7 qa-engineer needs-fixes 2026-12-07 <<'EOF'\nit's fine > not a file; rm src/a\nEOF",
  "node .agentic-team/bin/board-append.mjs lesson qa-engineer 2026-12-07 <<'EOF'\nrun > twice (why: it's flaky)\nEOF",
  'echo git push',
  'ls -la src | head',
  'find src -name "*.js" | wc -l',
  'test 2 -gt 1 && echo yes',
  'node -e "console.log(1 > 0)"',
  'echo $((3 > 2))',
  '[[ a > b ]] && echo y',
  'echo "$(git log -1)" > tmp/last',
  'perl -ne "print if /x/" src/a',
];

test('QA shell: obvious writes outside its folders and repo-changing git commands are blocked', () => {
  for (const [cmd, re] of BLOCKED) no(decide(sh(cmd), P()), re, cmd);
});

test('QA shell: reads, temp/build writes, quoted text, heredoc bodies and read-only git are allowed', () => {
  for (const cmd of ALLOWED) ok(decide(sh(cmd), P()), cmd);
});

test('QA shell: the base folder is the hook cwd, then the project; an unknown cd skips relative targets', () => {
  no(decide(sh('echo x > a', { cwd: '/p/src' }), P()), /\/p\/src\/a/);
  ok(decide(sh('echo x > a', { cwd: '/p/tmp' }), P()));
  ok(decide(sh('echo x > a', { cwd: '/tmp/qa' }), P()));
  no(decide(sh('cd "$WORK" && echo x > a'), P()), /cannot follow/, 'base unknown after cd $VAR: refused (review #1)');
  no(decide(sh('cd "$WORK" && echo x > /p/src/a'), P()), /src\/a/, 'absolute targets are still checked');
  no(decide(sh('cd tmp && cd .. && echo x > a'), P()), /\/p\/a/);
});

test('QA shell: PowerShell cmdlets and aliases that write are checked like Bash', () => {
  no(decide(ps('Set-Content -Path src/a -Value x'), P()), /src\/a/);
  no(decide(ps('"x" | Out-File src/a'), P()), /src\/a/);
  no(decide(ps('Add-Content src/a "x"'), P()), /src\/a/);
  no(decide(ps('Remove-Item -Recurse src'), P()), /src/);
  no(decide(ps('Copy-Item tmp/a src/a'), P()), /src\/a/);
  no(decide(ps('Move-Item -Path src/a -Destination tmp/a'), P()), /src\/a/);
  no(decide(ps('ni src/x'), P()), /src\/x/);
  no(decide(ps('"x" > src/a'), P()), /src\/a/);
  no(decide(ps('set-content src/a x'), P()), /src\/a/, 'case-insensitive');
  no(decide(ps('git checkout .'), P()), /git checkout/);
  no(decide(ps('Invoke-WebRequest https://x.example/a -OutFile src/a'), P()), /src\/a/);
  ok(decide(ps('iwr http://localhost:3000 -OutFile tmp/a'), P()));
  no(decide(ps('curl.exe -s https://x.example/a -o src/a'), P()), /src\/a/);
  ok(decide(ps("Set-Content -Path tmp/a -Value 'src/a'"), P()));
  ok(decide(ps('Get-Content src/a | Select-Object -First 5'), P()));
  ok(decide(ps('node t.js > $null'), P()));
  ok(decide(ps('Copy-Item src/a tmp/a'), P()));
  ok(decide(ps("$OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n@'\nit's done > src/a; rm src/a\n'@ | node .agentic-team/bin/board-append.mjs board T7 qa-engineer needs-fixes 2026-12-07"), P()), 'the documented board-append here-string');
});

test('QA shell: simulated Windows paths', () => {
  no(decide(sh('echo x > src\\app.js'), W()), /app\.js/);
  no(decide(sh('echo x > "C:\\Work\\My Proj\\README.md"'), W()), /README\.md/);
  ok(decide(sh('echo x > C:\\Temp\\out.txt'), W()));
  ok(decide(sh('echo x > tmp\\out.txt'), W()));
  ok(decide(ps('node t.js > NUL'), W()));
});

test('QA shell rule is only for qa-engineer; builders keep their own rules', () => {
  for (const role of ['ai-engineer', 'prompt-engineer']) {
    ok(decide({ ...sh('echo x > src/a'), agent_type: role }, P()), role);
    ok(decide({ ...sh('git commit -m x'), agent_type: role }, P()), role);
  }
  no(decide({ ...sh('echo x > src/a'), agent_type: 'agentic-team:qa-engineer' }, P()), /src\/a/, 'plugin role name');
});

test('QA shell refusal uses the BLOCKED text with the section 9 pointer', () => {
  const input = sh('echo x > src/app.js');
  const d = decide(input, P());
  no(d, /qa-engineer never edits the work/);
  const msg = refusalMessage(input, d.reason);
  assert.match(msg, /BLOCKED: Bash by qa-engineer/);
  assert.match(msg, /section 9/);
});

test('qaShellWrites returns the write targets and git subcommands it found', () => {
  const r = qaShellWrites('cd src && echo x > a; git commit -m y', { base: '/p', path: path.posix });
  assert.deepEqual(r.targets, ['/p/src/a']);
  assert.deepEqual(r.git, ['commit']);
});

test('Codex shim: QA shell writes are refused there too', () => {
  const input = { hook_event_name: 'PreToolUse', cwd: '/p', tool_name: 'Bash', agent_type: 'qa-engineer', tool_input: { command: 'echo x > src/a' } };
  no(decideCodex(input, P()), /src\/a/);
});

test('QA shell rule stays linear and fast on large padded commands (400 KB well inside the hook budget)', () => {
  const timed = (n) => {
    const t0 = process.hrtime.bigint();
    no(decide(sh('x '.repeat(n) + 'echo x > src/a'), P()), /src\/a/);
    return Number(process.hrtime.bigint() - t0) / 1e6;
  };
  const small = Math.max(...Array.from({ length: 10 }, () => timed(20000))); // 40 KB, slowest of 10 runs
  const big = timed(200000); // 400 KB
  // Real hook budget is 10 s; a wall-clock bound of 1 s is honest on slow CI runners, and a 10x larger input must not cost much more than 10x.
  assert.ok(big < 1000, `${big.toFixed(1)} ms`);
  assert.ok(big < 30 * small + 200, `400 KB ${big.toFixed(1)} ms vs 40 KB ${small.toFixed(1)} ms`);
  const shapes = {
    'quotes': (n) => '"a" '.repeat(n),
    'open quote': (n) => 'echo "' + 'a\\"'.repeat(n),
    'redirects': (n) => '> tmp/a '.repeat(n),
    'heredoc': (n) => 'cat <<E\n' + 'x\n'.repeat(n),
    'nested sh -c': (n) => 'bash -c "'.repeat(n),
    'cd chain': (n) => 'cd a && '.repeat(n),
    'git opts': (n) => 'git' + ' -C a'.repeat(n),
    'nested $(': (n) => 'echo ' + '$('.repeat(n),
    'many $(x)': (n) => 'echo ' + '"$(x > tmp/a)" '.repeat(n),
    'backticks': (n) => '`a` '.repeat(n),
    '[[ > ]]': (n) => '[[ ' + 'a > b '.repeat(n),
  };
  for (const [name, make] of Object.entries(shapes)) {
    const times = [];
    for (const n of [5000, 10000, 20000, 40000]) {
      const cmd = make(n);
      const t1 = process.hrtime.bigint();
      decide(sh(cmd), P());
      times.push(Number(process.hrtime.bigint() - t1) / 1e6);
    }
    assert.ok(times[3] < 1000, `${name}: ${times.map((t) => t.toFixed(0)).join(' / ')} ms`);
    assert.ok(times[3] < 16 * times[0] + 100, `${name} grows faster than linear: ${times.map((t) => t.toFixed(0)).join(' / ')} ms`);
  }
});

// Review #1: when the parser loses track it refuses, it does not allow.
test('QA shell: a command the parser cannot follow is refused (review #1)', () => {
  const H = P({ home: '/hm/u' });
  for (const cmd of [
    'echo "$(echo "(")"; rm -rf src',
    'echo $(echo ")") > src/app.js',
    'echo "$(grep -c ")" src/app.js)" > src/count.txt',
    'cd ~ && touch y',
    'cd - && rm src/app.js',
    'cd "$HOME" && rm x',
    'popd && rm x',
    'echo x > ~/x',
    "bash <<'EOF'\nrm src/app.js\nEOF",
    'sh < tmp/script.sh',
    'echo $(',
    'echo `rm src/a',
    'echo $(echo $(echo $(rm src/a)))',
  ]) no(decide(sh(cmd), H), null, cmd);
  no(decide(sh('echo x > ~/x'), P()), /cannot follow/, 'no home known: refused');
  no(decide(sh('echo x > ~/x'), H), /\/hm\/u\/x/, 'home known: the expanded path is checked');
  ok(decide(sh('echo "$(git log -1 --format=\'%s (%h)\')" > tmp/x'), H), 'quoted ( inside $( ) with a legal target');
  ok(decide(sh('cd ~/proj && echo x > /tmp/a'), H), 'absolute target after cd ~');
  ok(decide(sh('bash tmp/check.sh'), H), 'a script file is a documented bypass, not lost');
  ok(decide(sh('bash -c "npm test"'), H));
});

// Review #8: pin the two-level reading and find -delete.
test('QA shell: $( ), sh -c and eval are read two levels deep; find -delete is checked (review #8)', () => {
  no(decide(sh('echo $(echo $(rm src/a))'), P()), /src\/a/);
  no(decide(sh("sh -c \"sh -c 'rm src/a'\""), P()), /src\/a/);
  no(decide(sh("eval \"eval 'rm src/a'\""), P()), /src\/a/);
  ok(decide(sh('echo $(echo $(cat src/a))'), P()), 'level 2 is read, so a read is allowed');
  ok(decide(sh("sh -c \"sh -c 'cat src/a'\""), P()));
  no(decide(sh('find src -delete'), P()), /src/);
  ok(decide(sh('find tmp -delete'), P()));
});

// Ultron #2, #3, #5: a cd that may have failed, ~, and scripts fed through stdin.
test('QA shell: a cd not followed by && makes the folder unknown; stdin scripts and heredoc $( ) are read or refused', () => {
  for (const cmd of [
    'cd tmp/missing; echo x > src/a.txt',
    'cd tmp/typo; rm -rf *',
    'cd tmp & echo x > src/a.txt',
    'false && cd tmp; echo x > src/a.txt',
    'cd tmp | true; touch a',
    'cd; rm -f .zshrc',
    "sh <<EOF\ntouch src/proofG\nEOF",
    "echo 'touch src/proofG2' | sh",
    "bash <<< 'touch src/x'",
  ]) no(decide(sh(cmd), P({ home: '/hm/u' })), null, cmd);
  no(decide(sh('cat <<EOF\n$(touch src/proofB)\nEOF'), P()), /proofB/, 'unquoted heredoc expands $( )');
  no(decide(sh('cat <<EOF > tmp/x\nline `rm src/a`\nEOF'), P()), /src\/a/);
  ok(decide(sh("cat <<'EOF' > tmp/x\n$(touch src/proofB)\nEOF"), P()), 'a quoted heredoc is literal text');
  ok(decide(sh('cat <<EOF > tmp/x\ndate: $(date)\nEOF'), P()));
  ok(decide(sh('cd tmp && echo hi > out.txt'), P()));
  ok(decide(sh('(cd tmp && echo y > z)'), P()));
  ok(decide(sh('cd src && ls'), P()));
  no(decide(sh('cd tmp; echo hi > out.txt'), P()), /cannot follow/, 'documented price: use && after cd');
});

// QA review #2 / security review #9: an over-long path is refused before any file system walk.
test('QA shell and Write: a target over 4096 characters is refused fast, also by the real hook process', async () => {
  const { realEnvFor } = await import('../scripts/hooks/guard.mjs');
  const proj = fs.realpathSync(tmpDir('agentic-guardlong-'));
  const env = { ...realEnvFor({ cwd: proj }, { CLAUDE_PROJECT_DIR: proj }), tmpdir: '/no-such-tmp', tmpdirs: [] };
  const deep = 'tmp/' + 'zz/'.repeat(130000) + 'f';
  let t0 = process.hrtime.bigint();
  no(decide(sh(`touch ${deep}`), env), /tmp[\\/]zz/); // Windows shows backslashes
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 500, 'decided in under 500 ms');
  t0 = process.hrtime.bigint();
  no(decide({ tool_name: 'Write', agent_type: 'qa-engineer', tool_input: { file_path: path.join(proj, deep) } }, env));
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 500, 'Write decided in under 500 ms');
  const input = JSON.stringify({ tool_name: 'Bash', agent_type: 'qa-engineer', cwd: proj, tool_input: { command: `touch ${'tmp/' + 'zz/'.repeat(270000)}f; rm -rf src` } });
  t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'hooks', 'guard.mjs')], { input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: proj } });
  assert.equal(r.status, 2, r.stderr.slice(0, 300));
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 5000, 'the hook process finishes far inside its 10 s timeout');
});

// Security review #4: an allowed folder that is a link out of the project is not allowed.
test('QA: an allowed project folder that links outside the project counts as outside (shell and Write)', { skip: process.platform === 'win32' && 'symlinks need extra rights on Windows' }, async () => {
  const { realEnvFor } = await import('../scripts/hooks/guard.mjs');
  const proj = fs.realpathSync(tmpDir('agentic-guarddist-'));
  const outside = fs.realpathSync(tmpDir('agentic-outside-'));
  fs.symlinkSync(outside, path.join(proj, 'dist'));
  fs.mkdirSync(path.join(proj, 'tmp'));
  const env = { ...realEnvFor({ cwd: proj }, { CLAUDE_PROJECT_DIR: proj }), tmpdir: '/no-such-tmp', tmpdirs: [] };
  no(decide(sh('echo x > dist/f', { cwd: proj }), env), /dist/);
  no(decide({ tool_name: 'Write', agent_type: 'qa-engineer', tool_input: { file_path: path.join(proj, 'dist', 'f') } }, env));
  ok(decide(sh('echo x > tmp/f', { cwd: proj }), env));
  ok(decide({ tool_name: 'Write', agent_type: 'qa-engineer', tool_input: { file_path: path.join(proj, 'tmp', 'f') } }, env));
});

// QA review #3 and #7, security review #1: git is an allow-list of read-only subcommands.
test('QA git: everything not on the read-only list is a write; file outputs are checked; -c is refused', () => {
  for (const [cmd, re] of [
    ['git symbolic-ref HEAD refs/heads/x', /git symbolic-ref/],
    ['git merge-file src/app.js tmp/a tmp/b', /git merge-file/],
    ['git lfs pull', /git lfs/],
    ['git mergetool', /git mergetool/],
    ['git notes add -m x', /git notes/],
    ['git reflog expire --all', /git reflog/],
    ['git reflog delete HEAD@{1}', /git reflog/],
    ['git gc --prune=now', /git gc/],
    ['git ci -m x', /git ci/],
    ['git diff --output=src/x', /src\/x/],
    ['git diff --no-index --output src/y a b', /src\/y/],
    ['git format-patch -o src HEAD~1', /\/p\/src/],
    ['git format-patch HEAD~1', /\/p\b/],
    ['git archive -o src/a.tar HEAD', /a\.tar/],
    ['git archive --output=src/b.tar HEAD', /b\.tar/],
    ['git -c alias.c=commit c -m x', /git -c/],
    ["git -c 'alias.w=!echo x > src/proof.txt' w", /git -c/],
    ["git -c core.fsmonitor='touch src/x' status", /git -c/],
    ['git --config-env=core.fsmonitor=X status', /git -c/],
    ['git clone . src/c', /src\/c/],
    ['git apply tmp/p.diff', /git apply/],
    ['git clean -fd', /git clean/],
    ['git commit -n -m x', /git commit/],
    ['git worktree add tmp/w', /git worktree/],
  ]) no(decide(sh(cmd), P()), re, cmd);
  for (const cmd of [
    'git status', 'git log --oneline -5', 'git diff main...HEAD', 'git show HEAD:src/a', 'git blame src/a', 'git grep -n foo',
    'git rev-parse HEAD', 'git ls-files', 'git cat-file -p HEAD', 'git describe --tags', 'git fetch origin', 'git reflog', 'git reflog show',
    'git diff --output=tmp/d.diff', 'git format-patch -o tmp/p HEAD~1', 'git format-patch --stdout HEAD~1', 'git archive -o build/a.tar HEAD',
    'git apply --check tmp/p.diff', 'git apply --stat tmp/p.diff', 'git clean -n', 'git clean --dry-run -d', 'git add -n .', 'git add --dry-run src',
    'git clone . tmp/c', 'git help log', 'git --version', 'git version',
  ]) ok(decide(sh(cmd), P()), cmd);
});

test('builders: a git alias cannot rename push (git -c alias.*, git config alias.*); other -c is fine', () => {
  for (const cmd of ['git -c alias.p=push p origin main', 'git config alias.p push; git p', 'git config --global alias.p push', 'git -c Alias.P=push P']) {
    no(decide({ ...sh(cmd), agent_type: 'ai-engineer' }, P()), /alias/, cmd);
  }
  for (const cmd of ['git -c user.name=x commit -m y', 'git commit -m y', 'git status', 'git config user.name x']) ok(decide({ ...sh(cmd), agent_type: 'ai-engineer' }, P()), cmd);
});

// Security review #6, #7, #10; QA review #4, #5, #6.
test('QA shell: option clusters, links, cmd /c, PowerShell iex and & { }, archives and formatters', () => {
  for (const [cmd, re] of [
    ['curl -sSLo src/a.txt https://x.example/a', /a\.txt/],
    ['curl -fsSLo src/b https://x.example/b', /src\/b/],
    ['wget -qO src/c https://x.example/c', /src\/c/],
    ['cp -rt src tmp/x', /\/p\/src/],
    ['ln src/a.txt tmp/hl', /src\/a\.txt/],
    ['ln -s ../src tmp/l2 && echo x > tmp/l2/p', /src/],
    ['tar -xf tmp/a.tar -C src', /\/p\/src/],
    ['tar xzf tmp/a.tgz', /\/p\b/],
    ['tar -czf src/a.tgz tmp', /a\.tgz/],
    ['unzip -o tmp/a.zip -d src', /\/p\/src/],
    ['unzip tmp/a.zip', /\/p\b/],
    ['npx prettier --write src', /\/p\/src/],
    ['prettier -w src/a.js', /a\.js/],
    ['npx eslint --fix src', /\/p\/src/],
    ['npx @biomejs/biome format --write .', /\/p\b/],
    ['npm version patch', /package\.json/],
    ['npm pkg set name=x', /package\.json/],
    ['patch -p1 < tmp/p.diff', /\/p\b/],
  ]) no(decide(sh(cmd), P()), re, cmd);
  for (const cmd of ['curl -sSLo tmp/f https://x.example/f', 'wget -qO tmp/g https://x.example/g', 'ln -s tmp/a tmp/b', 'tar -xf tmp/a.tar -C tmp/x', 'tar -tf tmp/a.tar',
    'unzip -l tmp/a.zip', 'unzip tmp/a.zip -d tmp/u', 'npx prettier --check src', 'npx eslint src', 'npm pkg get name', 'patch --dry-run -p1 < tmp/p.diff', 'cd tmp && tar -xf a.tar']) ok(decide(sh(cmd), P()), cmd);
  no(decide(sh('cmd /c "echo x > src\\app.js"'), W()), /app\.js/);
  no(decide(sh('cmd.exe /c del src\\app.js'), W()), /app\.js/);
  no(decide(ps('cmd /c "echo x > src\\app.js"'), W()), /app\.js/);
  no(decide(ps('cmd /k del src\\app.js'), W()), /app\.js/);
  ok(decide(ps('cmd /c dir src'), W()));
  no(decide(ps('Expand-Archive tmp/a.zip -DestinationPath src'), P()), /\/p\/src/);
  no(decide(ps('Expand-Archive tmp/a.zip src'), P()), /\/p\/src/);
  no(decide(ps('Compress-Archive -Path tmp/x -DestinationPath src/a.zip'), P()), /a\.zip/);
  ok(decide(ps('Expand-Archive tmp/a.zip -DestinationPath tmp/x'), P()));
  no(decide(ps('iex "Set-Content src/a x"'), P()), /src\/a/);
  no(decide(ps('Invoke-Expression "Remove-Item src/a"'), P()), /src\/a/);
  no(decide(ps('& { Set-Content src/a x }'), P()), /src\/a/);
  ok(decide(ps('iex "Get-Content src/a"'), P()));
});

test('QA refusal names the real OS temp folder and .agentic-team/tmp/ (QA review #4)', () => {
  const d = decide(sh('echo x > /tmp/qa.txt'), P({ tmpdir: '/var/folders/ab/T', tmpdirs: ['/var/folders/ab/T', '/private/var/folders/ab/T'] }));
  no(d, /OS temp folder \(\/var\/folders\/ab\/T\)/);
  assert.match(d.reason, /\.agentic-team\/tmp/);
});

// Security re-check N1: a cd in a pipeline or a background list does not move the folder; CDPATH.
test('QA shell: cd in a pipeline or a background list, and CDPATH, are not trusted (N1)', () => {
  no(decide(sh('echo | cd tmp && touch src/n1'), P()), /src\/n1/);
  no(decide(sh('cd tmp | cat && touch src/n1b'), P()), /src\/n1b/);
  no(decide(sh('cd tmp && ls & touch src/n2'), P()), /src\/n2/);
  no(decide(sh('export CDPATH=/elsewhere; cd tmp && touch x'), P()), /cannot follow/);
  no(decide(sh('CDPATH=/elsewhere cd tmp && touch x'), P()), /cannot follow/);
  ok(decide(sh('cd tmp && echo ok > a.txt'), P()));
  ok(decide(sh('cd tmp && ls & echo x > tmp/b'), P()));
});

// Security re-check N2: other ~ forms, brace and glob expansion in write targets.
test('QA shell: ~user, ~+, ~- and {a,b} / [x] / ? in a write target are refused (N2)', () => {
  const H = P({ home: '/hm/u' });
  for (const cmd of ['cd tmp && echo x > ~-/src/f', 'cd tmp && echo x > ~+/../src/f', 'cd tmp && rm -rf ~someone/Documents', 'cd tmp && echo x > ~someone/.zshrc',
    'touch tmp/{x,../src/n13}', 'echo x | tee tmp/{a,../src/n17}', 'touch tmp/[ab]', 'touch tmp/a?', 'cd ~someone && touch a']) no(decide(sh(cmd), H), null, cmd);
  for (const cmd of ['rm -rf tmp/*', 'touch tmp/a', 'echo x > "tmp/{a,b}"', "touch 'tmp/a?'", 'echo x > ~/proj-x/../../../tmp/f']) ok(decide(sh(cmd), H), cmd);
});

// Security re-check N3: an allowed folder that is a link to another project folder.
test('QA: tmp/, build/ and the other folders count only when they are real folders, not links inside the project (N3)', { skip: process.platform === 'win32' && 'symlinks need extra rights on Windows' }, async () => {
  const { realEnvFor } = await import('../scripts/hooks/guard.mjs');
  const proj = fs.realpathSync(tmpDir('agentic-guardn3-'));
  for (const d of ['src', '.git/hooks', 'tmp']) fs.mkdirSync(path.join(proj, d), { recursive: true });
  fs.symlinkSync(path.join(proj, 'src'), path.join(proj, 'build'));
  fs.symlinkSync(path.join(proj, '.git'), path.join(proj, 'out'));
  fs.symlinkSync(proj, path.join(proj, 'coverage'));
  const env = { ...realEnvFor({ cwd: proj }, { CLAUDE_PROJECT_DIR: proj }), tmpdir: '/no-such-tmp', tmpdirs: [] };
  no(decide(sh('echo x > build/n18', { cwd: proj }), env), /n18/);
  no(decide(sh('echo x > out/hooks/n19', { cwd: proj }), env), /n19/);
  no(decide(sh('echo x > coverage/n20', { cwd: proj }), env), /n20/);
  no(decide({ tool_name: 'Write', agent_type: 'qa-engineer', tool_input: { file_path: path.join(proj, 'build', 'f') } }, env));
  ok(decide(sh('echo x > tmp/f', { cwd: proj }), env));
});

// Security re-check N5 and the QA re-check git cases: read commands that write or run code.
test('QA git: output files, program options, refspecs, GIT_* settings and dry-run edge cases (N5)', () => {
  for (const [cmd, re] of [
    ['git log --output=src/e1', /src\/e1/],
    ['git show --output src/e2 HEAD', /src\/e2/],
    ["git grep -O'rm -rf src' add", /git grep/],
    ['git grep --open-files-in-pager=vim x', /git grep/],
    ["git fetch --upload-pack='rm src/a' .", /git fetch/],
    ['git ls-remote --upload-pack="rm src/a" .', /git ls-remote/],
    ['git archive --remote=. --exec="rm src/a" HEAD', /git archive/],
    ['git clone -u "rm src/a" . tmp/c', /git clone/],
    ['git fetch . HEAD:refs/heads/e5', /git fetch/],
    ['git fetch -u origin main:main', /git fetch/],
    ['git diff --ext-diff', /git diff/],
    ['git log --ext-diff -p', /git log/],
    ["GIT_EXTERNAL_DIFF='rm src/a' git diff", /cannot follow/],
    ["GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.fsmonitor GIT_CONFIG_VALUE_0='rm x' git status", /cannot follow/],
    ['GIT_PAGER="rm -rf src" git log', /cannot follow/],
    ['env GIT_SSH_COMMAND=x git fetch', /cannot follow/],
    ['export GIT_DIR=/x; git status', /cannot follow/],
    ['git --exec-path=x log', /git -c|exec-path/],
    ['git apply --stat --index tmp/p', /git apply/],
    ['git clean -n -f', /git clean/],
    ['git clean -fn', /git clean/],
    ['git add -nA', /git add/],
    ['git -c core.pager="rm -rf src" log', /git -c/],
    ['git -c core.fsmonitor=x status', /git -c/],
  ]) no(decide(sh(cmd), P()), re, cmd);
  for (const cmd of ['git -c color.ui=never log -1', 'git -c core.pager=cat diff', 'git -c user.name=x log -1', 'git -c core.quotepath=off status',
    'git fetch origin', 'git fetch --all --prune', 'git fetch origin main', 'git diff', 'git log -p -1', 'git diff --output=tmp/d', 'git grep -n foo',
    'git clean -n', 'git clean -nd', 'git apply --stat tmp/p', 'git ls-remote origin']) ok(decide(sh(cmd), P()), cmd);
});

// Re-check 2: abbreviated git options, a `*` in a folder part, GIT_* allow list, own refusal reasons, apply pins.
test('QA git: abbreviated long options that run a program are refused by unique prefix (re-check 2)', () => {
  for (const [cmd, re] of [
    ['git grep --open-f="touch src/x3" app', /git grep/],
    ['git fetch --upload-p="rm src/a" .', /git fetch/],
    ['git ls-remote --upload-p="rm src/a" .', /git ls-remote/],
    ['git clone --upload-p="rm src/a" . tmp/c', /git clone/],
    ['git archive --remote=. --ex="rm src/a" HEAD', /git archive/],
    ['git archive --ex all', /git archive/],
    ['git log --ext-di -p', /--ext-diff|runs a program/],
  ]) no(decide(sh(cmd), P()), re, cmd);
  for (const cmd of ['git diff --no-ext-diff', 'git log --no-ext-diff -p', 'git log --e', 'git fetch --all']) ok(decide(sh(cmd), P()), cmd);
});

test('QA: a `*` in a folder part of a write target can reach a link in tmp/ (re-check 2)', () => {
  for (const cmd of ['rm tmp/l*/app.js', 'cp tmp/a tmp/*/x', 'touch tmp/*/f']) no(decide(sh(cmd), P()), /cannot follow/, cmd);
  for (const cmd of ['rm tmp/*.log', 'cp src/*.js tmp/', 'rm -rf tmp/*', 'echo x > "tmp/l*/a"']) ok(decide(sh(cmd), P()), cmd);
});

test('QA: refusals say their own reason; harmless GIT_* settings are allowed (re-check 2)', () => {
  const why = (cmd) => decide(sh(cmd), P()).reason;
  assert.match(why("GIT_EXTERNAL_DIFF='rm src/a' git diff"), /GIT_\*/);
  assert.match(why('touch tmp/{a,../src/b}'), /brace/);
  assert.match(why('cd tmp && echo x > ~someone/.zshrc'), /~user|~/);
  assert.match(why('CDPATH=/x cd tmp && ls'), /CDPATH/);
  assert.doesNotMatch(why('GIT_EXTERNAL_DIFF=x git diff'), /after a cd, ~, stdin script/);
  assert.match(why('git log --ext-diff -p'), /--ext-diff/);
  for (const cmd of ['GIT_PAGER=cat git log', 'GIT_PAGER=less git log', 'GIT_TERMINAL_PROMPT=0 git fetch', 'GIT_OPTIONAL_LOCKS=0 git status', 'GIT_CONFIG_NOSYSTEM=1 git status']) ok(decide(sh(cmd), P()), cmd);
  for (const cmd of ['GIT_PAGER="rm x" git log', 'GIT_DIR=/x git status', 'GIT_SSH_COMMAND=x git fetch', 'GIT_PAGER=cat GIT_EXTERNAL_DIFF=x git diff']) no(decide(sh(cmd), P()), /GIT_\*/, cmd);
});

test('QA git: pins for reset --hard and apply options (re-check 2)', () => {
  for (const cmd of ['git reset --hard', 'git apply --check --apply tmp/p', 'git apply --apply --check tmp/p', 'git apply --check --index tmp/p']) no(decide(sh(cmd), P()), /git (reset|apply)/, cmd);
  ok(decide(sh('git apply --check -R tmp/p'), P()), 'apply --check -R');
});
