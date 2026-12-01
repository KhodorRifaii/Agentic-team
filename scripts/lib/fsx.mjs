// Creating a file that must not exist yet. One place for the no-clobber flags,
// so a test can prove a pre-existing file is never overwritten.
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
