// Test helpers: temp folders, a repo copy, and a fake file system for path.win32.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function tmpDir(prefix = 'agentic-test-') {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

// Copy the repo (without .git) into a temp folder and return its path.
export function repoCopy() {
  const dst = path.join(tmpDir('agentic-repo-'), 'repo');
  fs.cpSync(ROOT, dst, { recursive: true, filter: (src) => path.basename(src) !== '.git' });
  return dst;
}

// Dangerous test strings live only in data files.
export function badCommands() {
  return fs.readFileSync(path.join(ROOT, 'scripts', 'bad-commands.txt'), 'utf8').split('\n').filter((l) => l !== '');
}
export function goodCommands() {
  return fs.readFileSync(path.join(ROOT, 'scripts', 'good-commands.txt'), 'utf8').split('\n').filter((l) => l !== '');
}

// A fake fs for path.win32 tests. entries: { 'C:\\p': {type:'dir'} | {type:'file'} |
// {type:'link', to} | {type:'junction', to} }. A junction is reported as a plain
// folder by lstat (the worst case), but realpath resolves through it.
export function fakeFs(entries, p = path.win32) {
  const norm = (x) => p.normalize(x).toLowerCase().replace(/[\\]+$/, '') || x;
  const map = new Map(Object.entries(entries).map(([k, v]) => [norm(k), v]));
  const err = (code) => Object.assign(new Error(code), { code });
  const stat = (t) => ({
    isSymbolicLink: () => t === 'link',
    isDirectory: () => t === 'dir' || t === 'junction',
    isFile: () => t === 'file',
  });
  function real(x) {
    const parts = p.resolve(x);
    const root = p.parse(parts).root;
    let cur = root;
    for (const c of parts.slice(root.length).split(p.sep).filter(Boolean)) {
      cur = p.join(cur, c);
      const e = map.get(norm(cur));
      if (!e) throw err('ENOENT');
      if (e.type === 'link' || e.type === 'junction') cur = real(e.to);
    }
    return cur;
  }
  const realpathSync = (x) => real(x);
  realpathSync.native = realpathSync;
  return {
    lstatSync(x) {
      const e = map.get(norm(x));
      if (!e) throw err('ENOENT');
      return stat(e.type);
    },
    statSync(x) {
      const r = real(x);
      const e = map.get(norm(r));
      if (!e) throw err('ENOENT');
      return stat(e.type);
    },
    realpathSync,
  };
}
