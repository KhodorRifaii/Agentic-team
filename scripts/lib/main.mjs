// Is this module the script Node was started with?
// Node resolves symlinks in the main module's path, so import.meta.url is the real
// path. Compare it with the real path of argv[1]; a plain path.resolve() would miss a
// script started through a symlinked folder (macOS /tmp is a link to /private/tmp).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export function isMain(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  try {
    return fs.realpathSync(argv1) === fileURLToPath(metaUrl);
  } catch {
    return false;
  }
}
