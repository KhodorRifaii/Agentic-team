#!/usr/bin/env node
// Checks README.md: every `node install.mjs ...` line uses only options that
// `node install.mjs --help` lists, and every relative link points to a file.
// Usage: node scripts/check-readme.mjs [FILE]   (default README.md; exit 1 on a problem)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { splitLines } from './lib/commands.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function helpOptions(root = ROOT) {
  const r = spawnSync(process.execPath, [path.join(root, 'install.mjs'), '--help'], { encoding: 'utf8' });
  const opts = new Set((r.stdout || '').match(/^\s+(--[a-z-]+)/gm)?.map((x) => x.trim()) || []);
  const roles = ((r.stdout || '').match(/^Roles: (.*)$/m)?.[1] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return { opts, roles };
}

// Returns a list of problems (empty = ok).
export function checkReadme(text, file, { opts, roles }) {
  const problems = [];
  const dir = path.dirname(file);
  splitLines(text).forEach((raw, i) => {
    const line = raw.trim().replace(/^(\$|>|PS [^>]*>)\s*/, '');
    if (line.startsWith('node install.mjs')) {
      const toks = line.split(/\s+/).slice(2);
      for (let k = 0; k < toks.length; k++) {
        const t = toks[k];
        if (t.startsWith('--')) {
          if (!opts.has(t)) problems.push(`line ${i + 1}: unknown option ${t}`);
          if (t === '--target') k++;
        } else if (t !== '<role>' && t !== '<role...>' && !roles.includes(t) && !t.startsWith('<')) {
          problems.push(`line ${i + 1}: unknown role or argument ${t}`);
        }
      }
    }
    for (const m of raw.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const href = m[1];
      if (/^(https?:|mailto:|#)/.test(href)) continue;
      const rel = decodeURIComponent(href.split('#')[0]);
      if (rel && !fs.existsSync(path.join(dir, ...rel.split('/')))) problems.push(`line ${i + 1}: broken link ${href}`);
    }
  });
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.resolve(process.argv[2] || path.join(ROOT, 'README.md'));
  if (!fs.existsSync(file)) {
    process.stdout.write(`SKIP ${path.basename(file)} does not exist yet\n`);
  } else {
    const problems = checkReadme(fs.readFileSync(file, 'utf8'), file, helpOptions());
    for (const p of problems) process.stdout.write(`FAIL ${p}\n`);
    process.stdout.write(problems.length ? `FAILED ${problems.length} problems\n` : 'README OK\n');
    process.exitCode = problems.length ? 1 : 0;
  }
}
