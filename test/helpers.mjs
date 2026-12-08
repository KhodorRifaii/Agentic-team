// Test helpers: temp folders, a repo copy, and a fake file system for path.win32.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Every folder made by tmpDir() is removed when this process ends (node --test runs each
// test file in its own process, so each one cleans up after itself). Only folders made
// here are removed; the list is never filled from a directory scan.
const made = new Set();
let cleanupSet = false;
function cleanup() {
  for (const dir of made) {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); } catch { /* best effort */ }
  }
  made.clear();
}
function armCleanup() {
  if (cleanupSet) return;
  cleanupSet = true;
  process.on('exit', cleanup);
  // A killed test run (Ctrl-C, a cancelled `node --test`) skips 'exit' unless we exit ourselves.
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { cleanup(); process.exit(128 + (os.constants.signals[sig] || 0)); });
}

export function tmpDir(prefix = 'agentic-test-') {
  armCleanup();
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.add(raw);
  return fs.realpathSync(raw);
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
// {type:'link', to} | {type:'junction', to} | {type:'short', to} }. A junction is
// reported as a plain folder by lstat (the worst case), but realpath resolves through
// it and it has its own file id. A 'short' entry is a Windows 8.3 short name: lstat
// shows the same folder (same file id) as its long name, and realpath expands it.
export function fakeFs(entries, p = path.win32) {
  const norm = (x) => p.normalize(x).toLowerCase().replace(/[\\]+$/, '') || x;
  const map = new Map(Object.entries(entries).map(([k, v]) => [norm(k), v]));
  const err = (code) => Object.assign(new Error(code), { code });
  const ids = new Map([...map.keys()].map((k, i) => [k, BigInt(i + 1)]));
  const stat = (t, key) => ({
    isSymbolicLink: () => t === 'link',
    isDirectory: () => t === 'dir' || t === 'junction' || t === 'short',
    isFile: () => t === 'file',
    ino: ids.get(key) ?? 0n,
    dev: 1n,
  });
  function real(x) {
    const parts = p.resolve(x);
    const root = p.parse(parts).root;
    let cur = root;
    for (const c of parts.slice(root.length).split(p.sep).filter(Boolean)) {
      cur = p.join(cur, c);
      const e = map.get(norm(cur));
      if (!e) throw err('ENOENT');
      if (e.type === 'link' || e.type === 'junction' || e.type === 'short') cur = real(e.to);
    }
    return cur;
  }
  const realpathSync = (x) => real(x);
  realpathSync.native = realpathSync;
  return {
    lstatSync(x) {
      let e = map.get(norm(x));
      // a path through a short-name parent: look the entry up under the parent's real path
      if (!e) {
        let key;
        try { key = norm(p.join(real(p.dirname(x)), p.basename(x))); } catch { throw err('ENOENT'); }
        e = map.get(key);
        if (!e) throw err('ENOENT');
        return e.type === 'short' ? stat(map.get(norm(real(x))).type, norm(real(x))) : stat(e.type, key);
      }
      // a short name is the same entry as its long name: same type and file id
      if (e.type === 'short') { const k = norm(real(x)); return stat(map.get(k).type, k); }
      return stat(e.type, norm(x));
    },
    statSync(x) {
      const r = real(x);
      const e = map.get(norm(r));
      if (!e) throw err('ENOENT');
      return stat(e.type, norm(r));
    },
    realpathSync,
  };
}
