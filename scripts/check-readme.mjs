#!/usr/bin/env node
// Checks README.md: every `node .../install.mjs ...` line uses only options and roles
// that `node install.mjs --help` lists, `claude --agent` and launcher mentions name a
// real role, every relative link points to a file, at most 180 lines, no hype words.
// Usage: node scripts/check-readme.mjs [FILE]   (default README.md; exit 1 on a problem)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { splitLines } from './lib/commands.mjs';
import { isMain } from './lib/main.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function helpOptions(root = ROOT) {
  const r = spawnSync(process.execPath, [path.join(root, 'install.mjs'), '--help'], { encoding: 'utf8' });
  const opts = new Set((r.stdout || '').match(/^\s+(--[a-z-]+)/gm)?.map((x) => x.trim()) || []);
  const roles = ((r.stdout || '').match(/^Roles: (.*)$/m)?.[1] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return { opts, roles };
}

export const MAX_LINES = 180;
// Words that promise more than a README can show. Case-insensitive.
export const HYPE_RE = /best-in-class|revolutionary|10x|seamless|blazing|game-chang|world-class|cutting-edge|effortless|supercharge/i;

// Returns a list of problems (empty = ok).
export function checkReadme(text, file, { opts, roles }) {
  const problems = [];
  const dir = path.dirname(file);
  const lines = splitLines(text);
  if (lines.length > MAX_LINES) problems.push(`${lines.length} lines, more than ${MAX_LINES}`);
  // A plugin install names agents agentic-team:<role>.
  const roleOk = (r0) => { const r = r0.replace(/^agentic-team:/, ''); return roles.includes(r) || r === '<role>' || r === '<role>.cmd' || roles.map((x) => `${x}.cmd`).includes(r); };
  lines.forEach((raw, i) => {
    const n = i + 1;
    if (HYPE_RE.test(raw)) problems.push(`line ${n}: hype word: ${raw.match(HYPE_RE)[0]}`);
    // A command line that runs the installer by any path: node install.mjs, node ../x/install.mjs, node ..\x\install.mjs
    const line = raw.trim().replace(/^(\$|>|PS [^>]*>)\s*/, '');
    const m = line.match(/^node\s+(\S*[\\/])?install\.mjs(?:\s+(.*))?$/);
    if (m) {
      const toks = (m[2] || '').split(/\s+/).filter(Boolean);
      for (let k = 0; k < toks.length; k++) {
        const t = toks[k];
        if (t.startsWith('--')) {
          if (!opts.has(t)) problems.push(`line ${n}: unknown option ${t}`);
          if (t === '--target' || t === '--memory') k++;
        } else if (!roleOk(t) && t !== '<role...>') {
          problems.push(`line ${n}: unknown role or argument ${t}`);
        }
      }
    }
    // Allow-listed launch patterns: claude --agent <role> and .agentic-team/bin/<role> (or \bin\<role>.cmd)
    for (const a of raw.matchAll(/claude --agent ([^\s`"')]+)/g)) if (!roleOk(a[1])) problems.push(`line ${n}: unknown role in claude --agent ${a[1]}`);
    for (const a of raw.matchAll(/\.agentic-team[\\/]bin[\\/]([^\s`"')]+)/g)) if (!roleOk(a[1]) && a[1] !== 'board-append.mjs') problems.push(`line ${n}: unknown launcher ${a[1]}`);
    for (const lm of raw.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const href = lm[1];
      if (/^(https?:|mailto:|#)/.test(href)) continue;
      const rel = decodeURIComponent(href.split('#')[0]);
      if (rel && !fs.existsSync(path.join(dir, ...rel.split('/')))) problems.push(`line ${n}: broken link ${href}`);
    }
  });
  return problems;
}

if (isMain(import.meta.url)) {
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
