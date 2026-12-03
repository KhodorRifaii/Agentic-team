#!/usr/bin/env node
// Appends ONE line to .agentic-team/board.md or to a lessons file. It is meant to
// work the same from POSIX shells and PowerShell, because the free text comes in on
// stdin (never as an argument) and only plain words are arguments. The PowerShell
// form has not been run yet (see docs/open-items.md).
//
//   node .agentic-team/bin/board-append.mjs board <id> <owner> <status> <YYYY-MM-DD>   < text
//   node .agentic-team/bin/board-append.mjs lesson <role> <YYYY-MM-DD>                  < text
//
// Only the first line of stdin is used. Board text loses pipes and backslashes (apostrophes
// stay) and is refused if longer than 120 characters; lesson text is cut to 300. It refuses a
// symlinked file or folder (a real-path check is meant to catch Windows junctions too;
// not tested with a real junction yet), refuses a missing file, and checks the file did not get shorter. Self-contained on purpose: the installer copies it alone.
//
// Memory mode: if .agentic-team/memory.json exists, the board and lessons live in its
// memoryDir (same rules as scripts/lib/memory.mjs resolveStateDir, inlined here). A broken
// memory.json, or a memoryDir that is relative, missing, a file, a link or under a link,
// is refused; it never falls back to .agentic-team/. In memory mode a board id that has a
// brief (briefs/<id>.md) is written as the wikilink [[<memory folder name>/briefs/<id>]] (no | alias).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORD = /^[A-Za-z0-9._-]{1,40}$/;
// [[<memory folder name>/briefs/<id>]]; a folder name with | [ ] # ^ or \ would break the table or the link, so the plain id is kept.
const linkCell = (root, id) => { const dir = path.basename(root); return /[|[\]#^\\]/.test(dir) ? id : `[[${dir}/briefs/${id}]]`; };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ROLE = /^[a-z][a-z0-9-]{1,30}$/;

// YYYY-MM-DD and a real calendar day (2026-02-30 and 2026-13-99 are refused).
function realDate(s) {
  if (!DATE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

class Refuse extends Error {}

export function same(a, b, platform = process.platform) {
  const ci = platform === 'win32' || platform === 'darwin';
  return ci ? a.toLowerCase().normalize('NFC') === b.toLowerCase().normalize('NFC') : a === b;
}

// Same rule as scripts/lib/paths.mjs sameEntry (inlined: copied alone): a Windows 8.3
// short name expands under realpath but is the same folder entry (same lstat file id).
// fsx, px and platform are injectable so the Windows case is testable on any system.
export function sameEntry(p, real, realParent, fsx = fs, px = path, platform = process.platform) {
  if (!same(px.normalize(px.dirname(real)), px.normalize(realParent), platform)) return false;
  try {
    const a = fsx.lstatSync(p, { bigint: true });
    const b = fsx.lstatSync(real, { bigint: true });
    if (a.isSymbolicLink() || b.isSymbolicLink()) return false;
    return a.ino !== 0n && a.ino === b.ino && a.dev === b.dev;
  } catch {
    return false;
  }
}

// lstat plus a realpath check, so a junction that lstat does not report is still caught.
function refuseLink(p) {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) throw new Refuse(`refusing a symlink: ${p}`);
  const realParent = fs.realpathSync.native(path.dirname(p));
  const real = fs.realpathSync.native(p);
  const expect = path.join(realParent, path.basename(p));
  if (!same(path.normalize(real), path.normalize(expect)) && !sameEntry(p, real, realParent)) throw new Refuse(`refusing a link or junction: ${p} (or the file system has no stable file ids)`);
  return st;
}

// The state folder: memoryDir from <teamDir>/memory.json, or teamDir itself.
export function stateDir(teamDir) {
  const file = path.join(teamDir, 'memory.json');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e && e.code === 'ENOENT') return { dir: teamDir, memory: false };
    throw new Refuse(`cannot read ${file} (${e && e.code === 'EISDIR' ? 'it is a folder' : 'unreadable'}); fix or remove it`);
  }
  let j;
  try { j = JSON.parse(text); } catch { throw new Refuse(`${file} is not valid JSON; fix or delete it`); }
  const keys = j && typeof j === 'object' && !Array.isArray(j) ? Object.keys(j).sort().join(',') : '';
  if (keys !== 'memoryDir,version' || j.version !== 1 || typeof j.memoryDir !== 'string' || !j.memoryDir) {
    throw new Refuse(`${file} must be exactly {"version":1,"memoryDir":"<absolute path>"}`);
  }
  const dir = j.memoryDir;
  if (!path.isAbsolute(dir)) throw new Refuse(`memoryDir must be an absolute path: ${dir}`);
  if (dir.split(/[\\/]+/).some((c) => c.toLowerCase() === '.obsidian')) throw new Refuse(`memoryDir is inside an .obsidian folder: ${dir}`);
  let st;
  try { st = fs.lstatSync(dir); } catch { throw new Refuse(`the memory folder does not exist: ${dir}`); }
  if (st.isSymbolicLink()) throw new Refuse(`the memory folder is a symlink: ${dir}`);
  if (!st.isDirectory()) throw new Refuse(`the memory folder is not a folder: ${dir}`);
  // No link or junction anywhere above it: check each folder up to the root (a short
  // 8.3 name is not a link; see sameEntry).
  for (let d = path.resolve(dir); path.dirname(d) !== d; d = path.dirname(d)) {
    try { refuseLink(d); } catch (e) { throw new Refuse(`the memory folder is under a link or junction: ${dir} (${e.message})`); }
  }
  return { dir, memory: true };
}

// A file must stay inside the state folder after resolving links.
export function insideOrRefuse(root, file) {
  const realRoot = fs.realpathSync.native(root);
  const realFile = path.join(fs.realpathSync.native(path.dirname(file)), path.basename(file));
  const rel = path.relative(realRoot, realFile);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new Refuse(`refusing a path outside the state folder: ${file}`);
}

export function firstLine(input) {
  return (input.split(/\r?\n/)[0] || '').replace(/\r/g, ' ');
}

// teamDir: the .agentic-team folder. Returns the appended line.
export function append(teamDir, args, input) {
  const [kind, ...rest] = args;
  const state = stateDir(teamDir);
  const root = state.dir;
  let file;
  let line;
  let text = firstLine(input).trim();
  if (kind === 'board') {
    const [id, owner, status, date] = rest;
    if (rest.length !== 4 || ![id, owner, status].every((w) => WORD.test(w)) || !DATE.test(date)) {
      throw new Refuse('usage: board <id> <owner> <status> <YYYY-MM-DD>, plain words only, text on stdin');
    }
    if (!realDate(date)) throw new Refuse('date must be a real calendar day: YYYY-MM-DD');
    text = text.replace(/[|\\]/g, '').trim();
    if (text.length > 120) throw new Refuse(`board text is ${text.length} characters; the limit is 120. Shorten it to one line and run the command again (nothing was written)`);
    file = path.join(root, 'board.md');
    let cell = id;
    if (state.memory) {
      try { if (fs.lstatSync(path.join(root, 'briefs', `${id}.md`)).isFile()) cell = linkCell(root, id); } catch { /* no brief: plain id */ }
    }
    line = `| ${cell} | ${owner} | ${status} | ${text} | ${date} |`;
  } else if (kind === 'lesson') {
    const [role, date] = rest;
    if (rest.length !== 2 || !ROLE.test(role) || !DATE.test(date)) {
      throw new Refuse('usage: lesson <role> <YYYY-MM-DD>, text on stdin');
    }
    if (!realDate(date)) throw new Refuse('date must be a real calendar day: YYYY-MM-DD');
    text = text.slice(0, 300).trim();
    file = path.join(root, 'lessons', `${role}.md`);
    for (const d of [root, path.dirname(file)]) refuseLink(d);
    line = `- ${date}: ${text}`;
  } else {
    throw new Refuse('first argument must be board or lesson');
  }
  if (!text) throw new Refuse('the text on stdin is empty');
  refuseLink(root);
  let st;
  try { st = refuseLink(file); } catch (e) {
    if (e instanceof Refuse) throw e;
    throw new Refuse(`missing file: ${file} (run the installer first)`);
  }
  if (!st.isFile()) throw new Refuse(`not a regular file: ${file}`);
  insideOrRefuse(root, file);
  const before = st.size;
  const current = fs.readFileSync(file, 'utf8');
  const lead = current.length && !current.endsWith('\n') ? '\n' : '';
  // Same flag rule as scripts/lib/fsx.mjs openFlags('append') (inlined: copied alone).
  const c = fs.constants;
  const nofollow = process.platform !== 'win32' && Number.isInteger(c.O_NOFOLLOW) ? c.O_NOFOLLOW : 0;
  const flags = c.O_WRONLY | c.O_APPEND | nofollow;
  if (!Number.isInteger(flags)) throw new Refuse('invalid open flags on this platform');
  const fd = fs.openSync(file, flags);
  const fst = fs.fstatSync(fd);
  if (!fst.isFile() || (fst.ino && st.ino && (fst.ino !== st.ino || fst.dev !== st.dev))) { fs.closeSync(fd); throw new Refuse(`${file} changed while it was being opened`); }
  try { fs.writeSync(fd, `${lead}${line}\n`); } finally { fs.closeSync(fd); }
  if (fs.statSync(file).size < before) throw new Refuse(`${file} got shorter; stop and report`);
  return line;
}

// Same rule as scripts/lib/main.mjs (inlined: this file is copied into projects alone).
function isMain(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try { return fs.realpathSync(argv1) === fileURLToPath(metaUrl); } catch { return false; }
}

if (isMain(import.meta.url)) {
  const teamDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let input = '';
  try { input = fs.readFileSync(0, 'utf8'); } catch { input = ''; }
  try {
    const line = append(teamDir, process.argv.slice(2), input);
    const { dir, memory } = stateDir(teamDir);
    process.stdout.write(memory ? `appended to ${dir}: ${line}\n` : `appended: ${line}\n`);
  } catch (e) {
    process.stderr.write(`error: ${e.message}\n`);
    process.exitCode = 1;
  }
}
