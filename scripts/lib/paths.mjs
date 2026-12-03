// Path safety shared by the installer and the block writer.
// Every function takes an "env" with fs, path and platform so the Windows
// rules can be tested on any system with path.win32 and a fake fs.
import nodeFs from 'node:fs';
import nodePath from 'node:path';

export function realEnv() {
  return { fs: nodeFs, path: nodePath, platform: process.platform };
}

// win32 and darwin file systems are case-insensitive by default, and macOS may
// store a name in a different Unicode form (NFD) than the one typed (NFC).
export function pathKey(p, env) {
  const n = env.path.normalize(env.path.resolve(p));
  const t = n.length > 1 && /[\\/]$/.test(n) && env.path.dirname(n) !== n ? n.slice(0, -1) : n;
  return env.platform === 'win32' || env.platform === 'darwin' ? t.toLowerCase().normalize('NFC') : t;
}

export function samePath(a, b, env) {
  return pathKey(a, env) === pathKey(b, env);
}

const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(\..*)?$/i;
const BAD_CHARS = /[<>:"|?*\u0000-\u001f]/;

// Windows refuses these names, and names ending in a dot or a space.
export function badWin32Name(name) {
  if (name === '' || name === '.' || name === '..') return null;
  if (RESERVED.test(name)) return 'reserved name on Windows';
  if (BAD_CHARS.test(name)) return 'character not allowed on Windows (< > : " | ? * or a control character)';
  if (/[. ]$/.test(name)) return 'name ends with a dot or a space';
  return null;
}

// Components of an absolute path, without the root (drive, UNC share or /).
export function components(p, env) {
  const abs = env.path.resolve(p);
  const root = env.path.parse(abs).root;
  return abs.slice(root.length).split(env.path.sep).filter(Boolean);
}

function lstatOrNull(p, env) {
  try {
    return env.fs.lstatSync(p);
  } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return null;
    throw e;
  }
}

// A path is a link if lstat says so, or if its real path differs from
// realpath(parent)/name. The second test is meant to catch Windows junctions and
// other reparse points even if lstat does not report them as links (tested with a
// simulated junction only; not tested with a real junction yet).
export function isLink(p, env) {
  const st = lstatOrNull(p, env);
  if (!st) return false;
  if (st.isSymbolicLink()) return true;
  const parent = env.path.dirname(p);
  if (parent === p) return false;
  let real, realParent;
  try {
    real = env.fs.realpathSync.native ? env.fs.realpathSync.native(p) : env.fs.realpathSync(p);
    realParent = env.fs.realpathSync.native ? env.fs.realpathSync.native(parent) : env.fs.realpathSync(parent);
  } catch {
    return true; // cannot resolve: treat as unsafe
  }
  if (samePath(real, env.path.join(realParent, env.path.basename(p)), env)) return false;
  return !sameEntry(p, real, realParent, env);
}

// Windows 8.3 short names (for example PROGRA~1 for Program Files): realpath expands the name, so the
// strings differ although nothing is a link. It is the same folder entry when the
// expanded path sits in the same real parent and lstat (which does not follow links)
// gives the same file id for both names. A junction or link to a sibling has its own
// entry, so its id differs from its target's.
export function sameEntry(p, real, realParent, env) {
  if (!samePath(env.path.dirname(real), realParent, env)) return false;
  try {
    const a = env.fs.lstatSync(p, { bigint: true });
    const b = env.fs.lstatSync(real, { bigint: true });
    if (a.isSymbolicLink() || b.isSymbolicLink()) return false;
    return a.ino !== undefined && a.ino !== 0n && a.ino === b.ino && a.dev === b.dev;
  } catch {
    return false;
  }
}

export class Refusal extends Error {}

// guard(dst, stops, env): refuse if dst is a link, or if any parent up to the
// first stop folder (or the root) is a link or exists but is not a folder.
// stops: absolute folders where the walk ends (the target, the home folder).
// onClaudeDirLink(dir) may return a longer message for a linked Claude folder.
export function guard(dst, stops, env, onClaudeDirLink) {
  if (isLink(dst, env)) throw new Refusal(`refusing to write through a symlink: ${dst} (or the file system has no stable file ids)`);
  let g = env.path.dirname(dst);
  while (true) {
    if (stops.some((s) => samePath(g, s, env))) break;
    if (env.path.dirname(g) === g) break;
    if (isLink(g, env)) {
      const extra = onClaudeDirLink ? onClaudeDirLink(g) : null;
      throw new Refusal(`refusing to write through a symlink: ${g} (or the file system has no stable file ids)${extra ? '\n' + extra : ''}`);
    }
    const st = lstatOrNull(g, env);
    if (st && !st.isDirectory()) throw new Refusal(`not a folder: ${g} (nothing was changed)`);
    g = env.path.dirname(g);
  }
}

// Refuse a target whose own name is a link, and on Windows any component with
// a reserved name or a trailing dot or space.
export function checkTarget(target, env) {
  if (env.platform === 'win32') {
    for (const c of components(target, env)) {
      const why = badWin32Name(c);
      if (why) throw new Refusal(`bad target path component '${c}': ${why}`);
    }
  }
  if (isLink(target, env)) throw new Refusal(`refusing a symlinked target: ${target} (use the real folder; or the file system has no stable file ids)`);
}
