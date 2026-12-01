// File creation and rewriting with the same safety on Windows, macOS and Linux.
import fs from 'node:fs';

// createExclusive(dst, { data } | { src }): create dst and fail with EEXIST if
// anything (a file, a folder or a link) already has that name.
export function createExclusive(dst, { data, src }, fsx = fs) {
  if (src !== undefined) {
    fsx.copyFileSync(src, dst, fsx.constants.COPYFILE_EXCL);
    return;
  }
  fsx.writeFileSync(dst, data, { flag: 'wx' }); // O_CREAT | O_EXCL: also refuses a link at dst
}

// Open flags. O_NOFOLLOW is added only where it is a real number and the platform is
// not Windows (Windows has no O_NOFOLLOW). Never returns NaN.
//   'rewrite': read and write an existing file (no create, no truncate in open).
//              On Windows this is the documented string flag 'r+': CI showed that
//              the numeric O_WRONLY | O_TRUNC open fails there with EINVAL.
//   'append':  append to an existing file
export function openFlags(kind, constants = fs.constants, platform = process.platform) {
  if (kind === 'rewrite' && platform === 'win32') return 'r+';
  const nofollow = platform !== 'win32' && Number.isInteger(constants.O_NOFOLLOW) ? constants.O_NOFOLLOW : 0;
  let flags;
  if (kind === 'rewrite') flags = constants.O_RDWR | nofollow;
  else if (kind === 'append') flags = constants.O_WRONLY | constants.O_APPEND | nofollow;
  else throw new Error(`unknown open kind: ${kind}`);
  if (!Number.isInteger(flags) || !Number.isInteger(constants.O_RDWR) || !Number.isInteger(constants.O_WRONLY) || !Number.isInteger(constants.O_APPEND)) {
    throw new Error(`invalid open flags for ${kind} on ${platform}`);
  }
  return flags;
}

// The file behind fd is the same file lstat saw at path (dev and ino). Windows can
// report ino 0 for some file systems; then only the regular-file check applies.
export function sameFile(fdStat, pathStat) {
  if (!fdStat.isFile() || !pathStat.isFile()) return false;
  if (!fdStat.ino || !pathStat.ino) return true;
  return fdStat.ino === pathStat.ino && fdStat.dev === pathStat.dev;
}

// Rewrite an existing regular file in place (its mode stays): lstat before, open
// without create or truncate, compare fstat with lstat, then truncate and write.
export function rewriteInPlace(file, text, fsx = fs, platform = process.platform) {
  const before = fsx.lstatSync(file);
  if (before.isSymbolicLink() || !before.isFile()) throw new Error(`${file} is not a regular file`);
  const fd = fsx.openSync(file, openFlags('rewrite', fsx.constants, platform));
  try {
    if (!sameFile(fsx.fstatSync(fd), before)) throw new Error(`${file} changed while it was being opened`);
    fsx.ftruncateSync(fd, 0);
    fsx.writeFileSync(fd, text);
  } finally {
    fsx.closeSync(fd);
  }
}
