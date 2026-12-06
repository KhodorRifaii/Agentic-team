#!/usr/bin/env node
// Writes the agentic-team block into a project's CLAUDE.md, safely and repeatably.
// Usage: node scripts/claude-md-block.mjs --block BLOCKFILE [--file CLAUDE.md]
//
// - Exactly one start line, then exactly one end line after it: replace that block.
// - Neither marker: append the block after a blank line (create the file if missing).
// - Any other marker state: print STOP, change nothing, exit 1.
// - A symlinked CLAUDE.md, or one that is not a regular file: STOP. A real-path check is
//   meant to catch a Windows junction too (tested only with a simulated junction).
// Every line outside the block stays byte for byte. CRLF files keep CRLF.
// A file that is not valid UTF-8 (for example UTF-16, or Latin-1 text) or holds a
// NUL byte is refused, because rewriting it could change bytes outside the block.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLink, realEnv } from './lib/paths.mjs';
import { createExclusive, rewriteInPlace } from './lib/fsx.mjs';
import { isMain } from './lib/main.mjs';

export const START = 'agentic-team:start';
export const END = 'agentic-team:end';
const DEFAULT_MARKERS = { start: START, end: END };

export class Stop extends Error {}

// Strict UTF-8: a NUL byte or any invalid sequence stops. A UTF-8 BOM is kept as is.
export function decodeStrict(buf, label) {
  if (buf.includes(0)) throw new Stop(`${label} has NUL bytes (UTF-16 or binary?); it must be UTF-8 text`);
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
  } catch (e) {
    // Only an invalid byte sequence means "not UTF-8"; any other error is reported as it is.
    if (e && e.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') throw new Stop(`${label} is not valid UTF-8`);
    throw e;
  }
}

// Split into lines that keep their own line ending, so they can be rejoined exactly.
function rawLines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) || [];
}

// markers: the two marker strings of the block (default: the /assemble block in CLAUDE.md).
// The installer passes its own pairs for the AGENTS.md charter and the CLAUDE.md import.
export function plan(current, block, { start: START = DEFAULT_MARKERS.start, end: END = DEFAULT_MARKERS.end } = {}) {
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
    current = decodeStrict(fs.readFileSync(file), file);
  } catch (e) {
    if (e instanceof Stop) throw e;
    if (e.code !== 'ENOENT') throw e;
  }
  let block;
  let raw;
  try { raw = fs.readFileSync(blockFile); } catch (e) { throw new Stop(`cannot read the block file ${blockFile} (${e.code || e.message})`); }
  block = decodeStrict(raw, `the block file ${blockFile}`);
  const p = plan(current, block);
  if (current === null) {
    // A new file must not exist yet (no clobber, not even a link that appeared meanwhile).
    createExclusive(file, { data: p.text });
    return p.action;
  }
  // An existing file is rewritten in place, so its mode stays. Windows rejected the old
  // numeric write-and-truncate open with EINVAL; rewriteInPlace opens read-write, checks
  // it is still the same file, then truncates.
  rewriteInPlace(file, p.text);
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

if (isMain(import.meta.url)) {
  process.exitCode = cli(process.argv.slice(2));
}
