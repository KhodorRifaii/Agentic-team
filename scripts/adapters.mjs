#!/usr/bin/env node
// Prints the files the installer would generate for another coding tool, without writing
// anything. For a maintainer's live test in that tool.
// Usage: node scripts/adapters.mjs --tool codex|antigravity [--role ROLE] [--file AGENT.md]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAgent, FrontmatterError } from './lib/frontmatter.mjs';
import { generate, ADAPTERS, AdapterError } from './lib/adapters.mjs';
import { isMain } from './lib/main.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = `usage: node scripts/adapters.mjs --tool ${Object.keys(ADAPTERS).join('|')} [--role ROLE] [--file AGENT.md]`;

export function cli(args, { out, err, root = ROOT }) {
  let tool = null;
  let role = null;
  let file = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--tool' && i + 1 < args.length) tool = args[++i];
    else if (a === '--role' && i + 1 < args.length) role = args[++i];
    else if (a === '--file' && i + 1 < args.length) file = args[++i];
    else { err(USAGE); return 2; }
  }
  if (!tool || (role && file)) { err(USAGE); return 2; }
  const files = file ? [path.resolve(file)]
    : fs.readdirSync(path.join(root, 'agents')).sort().filter((r) => !role || r === role).map((r) => path.join(root, 'agents', r, 'agent.md')).filter((f) => fs.existsSync(f));
  if (!files.length) { err(`no such role: ${role}`); return 1; }
  try {
    for (const f of files) {
      const g = generate(tool, parseAgent(fs.readFileSync(f, 'utf8')));
      out(`==> ${g.path}`);
      out(g.text);
    }
  } catch (e) {
    if (e instanceof AdapterError || e instanceof FrontmatterError) { err(`error: ${e.message}`); return 1; }
    throw e;
  }
  return 0;
}

if (isMain(import.meta.url)) {
  process.exitCode = cli(process.argv.slice(2), { out: (s) => process.stdout.write(`${s}\n`), err: (s) => process.stderr.write(`${s}\n`) });
}
