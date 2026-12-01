// Parity: the old install.sh and the new install.mjs on the same fixtures.
// Temporary: deleted together with install.sh at the end of Step P.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { repoCopy, tmpDir, badCommands, ROOT as ROOT_DIR } from './helpers.mjs';

const haveBash = process.platform !== 'win32' && spawnSync('bash', ['-c', 'true']).status === 0;

// Lines and files that differ on purpose (listed in the step report).
const INTENDED_LINE = /\.cmd$/; // the new Windows launchers

function snapshot(dir) {
  const files = {};
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const rel = path.relative(dir, p);
      if (rel.endsWith('.cmd')) continue;
      if (e.isDirectory()) { files[rel + '/'] = ''; walk(p); }
      else if (e.isSymbolicLink()) files[rel] = `link -> ${path.relative(dir, fs.readlinkSync(p))}`;
      else files[rel] = fs.readFileSync(p, 'utf8') + ((fs.statSync(p).mode & 0o111) ? ' [x]' : '');
    }
  };
  walk(dir);
  return files;
}

function runBoth(name, args, prepare, extraEnv = {}) {
  const src = repoCopy();
  if (prepare.src) prepare.src(src);
  const res = {};
  for (const kind of ['old', 'new']) {
    const base = tmpDir(`parity-${kind}-`);
    const target = path.join(base, 'target dir');
    const home = path.join(base, 'home');
    fs.mkdirSync(home);
    if (prepare.target) prepare.target(target, base);
    const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home, ...extraEnv };
    const a = args.map((x) => (x === '@T' ? target : x));
    const r = kind === 'old'
      ? spawnSync('bash', [path.join(src, 'install.sh'), ...a], { env, encoding: 'utf8', input: '' })
      : spawnSync(process.execPath, [path.join(src, 'install.mjs'), ...a], { env, encoding: 'utf8', input: '' });
    const norm = (s) => s.split(base).join('<BASE>').split(src).join('<SRC>').split('/private<BASE>').join('<BASE>')
      .split('\n').filter((l) => !INTENDED_LINE.test(l)).join('\n');
    res[kind] = { code: r.status, out: norm(r.stdout), err: norm(r.stderr), tree: snapshot(base) };
  }
  return res;
}

const fixtures = [
  { name: 'empty target, --all --no-skills', args: ['--all', '--no-skills', '--target', '@T'], prepare: {} },
  { name: 'empty target, --all --dry-run (RUN lines)', args: ['--all', '--dry-run', '--target', '@T'], prepare: { target: (t) => fs.mkdirSync(t) } },
  { name: 'existing differing agent file', args: ['manager', '--no-skills', '--target', '@T'], prepare: { target: (t) => { fs.mkdirSync(path.join(t, '.claude', 'agents'), { recursive: true }); fs.writeFileSync(path.join(t, '.claude', 'agents', 'manager.md'), 'mine\n'); } } },
  { name: 'existing differing agent file with --force', args: ['manager', '--no-skills', '--force', '--target', '@T'], prepare: { target: (t) => { fs.mkdirSync(path.join(t, '.claude', 'agents'), { recursive: true }); fs.writeFileSync(path.join(t, '.claude', 'agents', 'manager.md'), 'mine\n'); } } },
  { name: 'existing lessons are kept', args: ['qa-engineer', '--no-skills', '--force', '--target', '@T'], prepare: { target: (t) => { fs.mkdirSync(path.join(t, '.agentic-team', 'lessons'), { recursive: true }); fs.writeFileSync(path.join(t, '.agentic-team', 'lessons', 'qa-engineer.md'), 'kept\n'); } } },
  { name: 'file where a folder is needed', args: ['manager', '--no-skills', '--target', '@T'], prepare: { target: (t) => { fs.mkdirSync(t); fs.writeFileSync(path.join(t, '.agentic-team'), 'x'); } } },
  { name: 'symlinked folder inside the target', args: ['manager', '--no-skills', '--force', '--target', '@T'], prepare: { target: (t, base) => { fs.mkdirSync(t); fs.mkdirSync(path.join(base, 'away')); fs.symlinkSync(path.join(base, 'away'), path.join(t, '.agentic-team')); } } },
  { name: 'bad command in a tsv', args: ['qa-engineer', '--target', '@T'], prepare: { target: (t) => fs.mkdirSync(t), src: (s) => { const f = path.join(s, 'agents', 'qa-engineer', 'skills.tsv'); const l = fs.readFileSync(f, 'utf8').split('\n'); const c = l[1].split('\t'); c[3] = badCommands().find((b) => b.includes('rm -rf')); l[1] = c.join('\t'); fs.writeFileSync(f, l.join('\n')); } } },
  { name: '--global with temp HOME and USERPROFILE', args: ['--all', '--global', '--no-skills', '--target', '@T'], prepare: {} },
];

for (const f of fixtures) {
  test(`parity: ${f.name}`, { skip: !haveBash }, () => {
    const r = runBoth(f.name, f.args, f.prepare);
    assert.equal(r.new.code, r.old.code, `exit codes\nold err: ${r.old.err}\nnew err: ${r.new.err}`);
    assert.equal(r.new.out, r.old.out);
    assert.equal(r.new.err, r.old.err);
    assert.deepEqual(r.new.tree, r.old.tree);
  });
}

// Intended difference: bash followed a symlinked target (cd + pwd -P); Node refuses it.
test('parity (intended difference): a symlinked target is followed by bash and refused by Node', { skip: !haveBash }, () => {
  const r = runBoth('symlinked target', ['manager', '--no-skills', '--target', '@T'], {
    target: (t, base) => { fs.mkdirSync(path.join(base, 'real')); fs.symlinkSync(path.join(base, 'real'), t); },
  });
  assert.equal(r.old.code, 0);
  assert.equal(r.new.code, 1);
  assert.match(r.new.err, /symlinked target/);
  assert.deepEqual(Object.keys(r.new.tree).filter((k) => k.startsWith('real/') && k !== 'real/'), []);
  assert.ok(Object.keys(r.old.tree).some((k) => k.startsWith('real/.claude')), 'bash wrote into the link target');
});

test('parity: build-skills-md.mjs writes the same SKILLS.md bytes as build-skills-md.sh', { skip: !haveBash }, () => {
  const src = repoCopy();
  const tsv = path.join(src, 'agents', 'manager', 'skills.tsv');
  fs.writeFileSync(tsv, fs.readFileSync(tsv, 'utf8') + 'extra\tx/y@extra\tMIT\tnpx -y skills add x/y --skill extra -y\twhy\n');
  assert.equal(spawnSync('bash', [path.join(src, 'scripts', 'build-skills-md.sh')], { cwd: src }).status, 0);
  const old = fs.readFileSync(path.join(src, 'SKILLS.md'), 'utf8');
  assert.equal(spawnSync(process.execPath, [path.join(src, 'scripts', 'build-skills-md.mjs')], { cwd: src }).status, 0);
  assert.equal(fs.readFileSync(path.join(src, 'SKILLS.md'), 'utf8'), old);
});

test('parity: validate.mjs runs every check validate.sh runs (same labels), plus listed new ones', { skip: !haveBash }, () => {
  const labels = (s) => s.split('\n').filter((l) => /^(ok|FAIL) /.test(l)).map((l) => l.replace(/^(ok  |FAIL) /, '').trim());
  const old = labels(spawnSync('bash', [path.join(ROOT_DIR, 'scripts', 'validate.sh')], { encoding: 'utf8' }).stdout);
  const now = labels(spawnSync(process.execPath, [path.join(ROOT_DIR, 'scripts', 'validate.mjs')], { encoding: 'utf8' }).stdout);
  const renamed = { 'allowed install-command pattern read from install.sh': 'allowed install-command pattern imported from scripts/lib/commands.mjs' };
  const missing = old.map((l) => renamed[l] || l).filter((l) => !now.includes(l));
  assert.deepEqual(missing, []);
  const added = now.filter((l) => !old.map((x) => renamed[x] || x).includes(l));
  assert.deepEqual(added.sort(), ['package.json has only name, type module, engines and scripts', `scan: no ${['C:', 'Users', ''].join('\\')} paths`, 'text files use LF line endings (CRLF only in .cmd and .bat)'].sort());
});
