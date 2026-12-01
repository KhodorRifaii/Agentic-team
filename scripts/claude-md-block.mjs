#!/usr/bin/env node
// Writes the agentic-team block into a project's CLAUDE.md, safely and repeatably.
// Usage: node scripts/claude-md-block.mjs --block BLOCKFILE [--file CLAUDE.md]
//
// - Exactly one start line, then exactly one end line after it: replace that block.
// - Neither marker: append the block after a blank line (create the file if missing).
// - Any other marker state: print STOP, change nothing, exit 1.
// - A symlinked (or junction) CLAUDE.md, or one that is not a regular file: STOP.
// Every line outside the block stays byte for byte. CRLF files keep CRLF.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLink, realEnv } from './lib/paths.mjs';

export const START = 'agentic-team:start';
export const END = 'agentic-team:end';

class Stop extends Error {}

// Split into lines that keep their own line ending, so they can be rejoined exactly.
function rawLines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) || [];
}

export function plan(current, block) {
  const bl = rawLines(block);
  if (!block.trim() || bl.filter((l) => l.includes(START)).length !== 1 || bl.filter((l) => l.includes(END)).length !== 1) {
    throw new Stop('the block file is empty or lacks its two markers');
  }
  if (current === null) return { action: 'created', text: block };
  const lines = rawLines(current);
  const s = lines.map((l, i) => (l.includes(START) ? i : -1)).filter((i) => i >= 0);
  const e = lines.map((l, i) => (l.includes(END) ? i : -1)).filter((i) => i >= 0);
  const eol = /\r\n/.test(current) ? '\r\n' : '\n';
  const fitted = block.replace(/\r?\n/g, eol);
  if (s.length === 1 && e.length === 1 && s[0] < e[0]) {
    let body = fitted;
    const endLine = lines[e[0]];
    if (!/\n$/.test(endLine)) body = body.replace(/\r?\n$/, ''); // the old block ended the file without a newline
    return { action: 'replaced', text: lines.slice(0, s[0]).join('') + body + lines.slice(e[0] + 1).join('') };
  }
  if (s.length === 0 && e.length === 0) {
    let pre = current;
    if (pre.length) {
      if (!pre.endsWith('\n')) pre += eol;
      pre += eol;
    }
    return { action: 'appended', text: pre + fitted };
  }
  throw new Stop(`the file has ${s.length} start and ${e.length} end markers${s.length === 1 && e.length === 1 ? ' (end before start)' : ''}`);
}

export function writeBlock(file, blockFile, env = realEnv()) {
  if (isLink(file, env)) throw new Stop(`${file} is a symlink or junction; never write through a link`);
  let current = null;
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile()) throw new Stop(`${file} exists but is not a regular file`);
    current = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e instanceof Stop) throw e;
    if (e.code !== 'ENOENT') throw e;
  }
  let block;
  try { block = fs.readFileSync(blockFile, 'utf8'); } catch { throw new Stop(`cannot read the block file ${blockFile}`); }
  const p = plan(current, block);
  const NOFOLLOW = fs.constants.O_NOFOLLOW || 0;
  // Created files must not exist yet; existing files are rewritten in place, so the mode stays.
  const flags = current === null
    ? fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | NOFOLLOW
    : fs.constants.O_WRONLY | fs.constants.O_TRUNC | NOFOLLOW;
  const fd = fs.openSync(file, flags, 0o644);
  try { fs.writeFileSync(fd, p.text); } finally { fs.closeSync(fd); }
  return p.action;
}

export function cli(args, cwd = process.cwd()) {
  let file = 'CLAUDE.md';
  let blockFile = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--block' && i + 1 < args.length) blockFile = args[++i];
    else if (args[i] === '--file' && i + 1 < args.length) file = args[++i];
    else { process.stderr.write('usage: node scripts/claude-md-block.mjs --block BLOCKFILE [--file CLAUDE.md]\n'); return 2; }
  }
  if (!blockFile) { process.stderr.write('usage: node scripts/claude-md-block.mjs --block BLOCKFILE [--file CLAUDE.md]\n'); return 2; }
  const target = path.resolve(cwd, file);
  try {
    const action = writeBlock(target, path.resolve(cwd, blockFile));
    process.stdout.write(`${action} the agentic-team block in ${file}\n`);
    return 0;
  } catch (e) {
    if (e instanceof Stop) { process.stderr.write(`STOP: ${e.message}; nothing was changed. Ask the human.\n`); return 1; }
    process.stderr.write(`STOP: ${e.message}; ask the human.\n`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = cli(process.argv.slice(2));
}
