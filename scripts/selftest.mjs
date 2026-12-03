#!/usr/bin/env node
// End-to-end self-test of a clean clone. No network, nothing installed.
// Usage: node scripts/selftest.mjs [--release]
//   --release  also checks that every commit author and committer is the noreply
//              identity (local use only; CI never passes it).
// Prints one line per step and SELFTEST PASSED, or the failing step and exit 1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/main.mjs';
import { identityProblems, IDENTITY_LOG_FORMAT } from './validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The one allowed identity lives in validate.mjs (the only file the private-data scan skips).

class StepFailed extends Error {}

// Credit trailers and AI credit lines that must never be in a commit message.
// Only these exact shapes count, so a subject such as "Fix the claude --agent
// launcher" is fine.
const CREDIT_RES = [
  /^\s*co-authored-by:/i,
  /^\s*claude-session:/i,
  /generated with \[?claude code/i,
  /^\s*🤖\s*generated with/i,
];
export function creditLines(messages) {
  return messages.split(/\r?\n/).filter((l) => CREDIT_RES.some((re) => re.test(l)));
}

// Summary counts from the spec reporter ("ℹ pass 12", "ℹ fail 0").
export function testCounts(output) {
  const n = (k) => { const m = output.match(new RegExp(`^ℹ ${k} (\\d+)`, 'm')); return m ? Number(m[1]) : null; };
  return { pass: n('pass'), fail: n('fail') };
}

export function selftest({ root = ROOT, release = false, log = (s) => process.stdout.write(`${s}\n`) } = {}) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-selftest-')));
  const clone = path.join(tmp, 'clone');
  const target = path.join(tmp, 'target project');
  const step = (name, fn) => {
    let detail;
    try { detail = fn(); } catch (e) { throw new StepFailed(`${name}: ${e.message}`); }
    log(`ok   ${name}${detail ? ` (${detail})` : ''}`);
  };
  const run = (file, args, cwd, opts = {}) => {
    const r = spawnSync(file, args, { cwd, encoding: 'utf8', input: opts.input ?? '' });
    if (r.error) throw new Error(`${path.basename(file)} ${args.join(' ')}: ${r.error.message}`);
    return r;
  };
  const node = (args, cwd) => run(process.execPath, args, cwd);
  const must = (r, what) => {
    if (r.status !== 0) {
      const tail = `${r.stdout}\n${r.stderr}`.split(/\r?\n/).filter((l) => /^(FAIL |✖ |error: |STOP: )/.test(l) && !/failing tests/.test(l)).slice(0, 4).join(' | ');
      throw new Error(`${what} exited ${r.status}${tail ? `: ${tail}` : ''}`);
    }
    return r;
  };
  const lastLine = (s) => s.trim().split(/\r?\n/).at(-1);

  try {
    step('clone the repo locally', () => {
      must(run('git', ['clone', '--quiet', '--no-hardlinks', root, clone], tmp), 'git clone');
      return run('git', ['log', '--oneline', '-1'], clone).stdout.trim();
    });
    step('validator passes in the clone', () => lastLine(must(node(['scripts/validate.mjs'], clone), 'node scripts/validate.mjs').stdout));
    step('unit tests pass in the clone', () => {
      // The spec reporter is named explicitly: without a TTY, Node 20 and 22 default to TAP.
      const r = must(node(['--test', '--test-reporter=spec'], clone), 'node --test');
      const c = testCounts(r.stdout);
      if (c.pass === null || c.fail !== 0) throw new Error(`could not read the test summary (pass ${c.pass}, fail ${c.fail})`);
      return `pass ${c.pass}`;
    });
    step('SKILLS.md is up to date', () => lastLine(must(node(['scripts/build-skills-md.mjs', '--check'], clone), 'build-skills-md --check').stdout));
    step('README check passes', () => lastLine(must(node(['scripts/check-readme.mjs'], clone), 'check-readme').stdout));

    // Distinct install commands: a skill linked by two roles is listed and run once.
    const cmdSet = new Set();
    for (const r of fs.readdirSync(path.join(clone, 'agents'))) {
      const t = path.join(clone, 'agents', r, 'skills.tsv');
      if (fs.existsSync(t)) for (const l of fs.readFileSync(t, 'utf8').split(/\r?\n/).slice(1)) if (l.trim()) cmdSet.add(l.split('\t')[3]);
    }
    const rows = cmdSet.size;
    step('dry run changes nothing and lists every skill command', () => {
      const r = must(node(['install.mjs', '--all', '--dry-run', '--target', target], clone), 'install --dry-run');
      const runs = (r.stdout.match(/^RUN /gm) || []).length;
      if (runs !== rows) throw new Error(`${runs} RUN lines for ${rows} distinct skill commands`);
      if (fs.existsSync(target)) throw new Error('the dry run created the target');
      return `${runs} RUN lines`;
    });
    step('copy-only install (--no-skills) into a temp target', () => {
      const r = must(node(['install.mjs', '--all', '--no-skills', '--target', target], clone), 'install --no-skills');
      if (/^RUN /m.test(r.stdout)) throw new Error('listed skill commands under --no-skills');
    });
    const roles = fs.readdirSync(path.join(clone, 'agents')).filter((r) => fs.statSync(path.join(clone, 'agents', r)).isDirectory()).sort();
    step('expected files exist in the target', () => {
      const want = ['.agentic-team/board.md', '.agentic-team/decisions.md', '.agentic-team/bin/board-append.mjs',
        '.agentic-team/shared/approvals.md', '.agentic-team/shared/agent-rules.md', '.agentic-team/briefs', '.agentic-team/plans', '.agentic-team/prompts',
        '.claude/skills/assemble/SKILL.md', '.claude/skills/new-agent/SKILL.md', 'drafts'];
      for (const r of roles) want.push(`.claude/agents/${r}.md`, `.agentic-team/lessons/${r}.md`, `.agentic-team/bin/${r}`, `.agentic-team/bin/${r}.cmd`);
      const missing = want.filter((f) => !fs.existsSync(path.join(target, ...f.split('/'))));
      if (missing.length) throw new Error(`missing: ${missing.join(', ')}`);
      return `${want.length} paths`;
    });
    step('every agent has Direct chat mode and references board.md', () => {
      const bad = roles.filter((r) => {
        const t = fs.readFileSync(path.join(target, '.claude', 'agents', `${r}.md`), 'utf8');
        return !/^## Direct chat mode$/m.test(t) || !t.includes('board.md');
      });
      if (bad.length) throw new Error(bad.join(', '));
    });
    step('every launcher runs claude --agent <role>', () => {
      const bad = roles.filter((r) => {
        const sh = fs.readFileSync(path.join(target, '.agentic-team', 'bin', r), 'utf8');
        const cmd = fs.readFileSync(path.join(target, '.agentic-team', 'bin', `${r}.cmd`), 'utf8');
        return !sh.includes(`exec claude --agent ${r} "$@"`) || !cmd.includes(`call claude --agent ${r} %*`);
      });
      if (bad.length) throw new Error(bad.join(', '));
    });
    step('installed board-append adds one line each time and refuses bad input', () => {
      const board = path.join(target, '.agentic-team', 'board.md');
      const tool = path.join(target, '.agentic-team', 'bin', 'board-append.mjs');
      const count = () => fs.readFileSync(board, 'utf8').split('\n').length;
      let n = count();
      const before = fs.readFileSync(board, 'utf8');
      const bad = run(process.execPath, [tool, 'board', 'S0;x', 'qa-engineer', 'done', '2026-01-01'], target, { input: 'x\n' });
      if (bad.status === 0 || fs.readFileSync(board, 'utf8') !== before) throw new Error('board-append accepted a bad id or changed the board');
      for (const id of ['S3', 'S4']) {
        must(run(process.execPath, [tool, 'board', id, 'qa-engineer', 'done', '2026-01-01'], target, { input: 'selftest append\n' }), 'board-append');
        const m = count();
        if (m !== n + 1) throw new Error(`board-append: line count went from ${n} to ${m}`);
        n = m;
      }
      return `${n} lines`;
    });
    step('git log has no credit trailers', () => {
      const hit = creditLines(must(run('git', ['log', '--format=%B'], clone), 'git log').stdout);
      if (hit.length) throw new Error(hit.slice(0, 2).join(' | '));
    });
    if (release) {
      step('release: every author and committer is the noreply identity', () => {
        const other = identityProblems(must(run('git', ['log', `--format=${IDENTITY_LOG_FORMAT}`], clone), 'git log').stdout);
        if (other.length) throw new Error(`other identities: ${other.join('; ')}`);
      });
      step('release: validator --release passes', () => lastLine(must(node(['scripts/validate.mjs', '--release'], clone), 'validate --release').stdout));
    }
    log('SELFTEST PASSED');
    return 0;
  } catch (e) {
    if (e instanceof StepFailed) { log(`FAIL ${e.message}`); log('SELFTEST FAILED'); return 1; }
    throw e;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--release')) { process.stderr.write('usage: node scripts/selftest.mjs [--release]\n'); process.exit(2); }
  process.exitCode = selftest({ release: args.includes('--release') });
}
