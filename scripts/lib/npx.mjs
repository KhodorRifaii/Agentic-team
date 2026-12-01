// Runs an allowed skill command without any shell.
//
// On Windows, npx is a .cmd file, and Node refuses to spawn .cmd or .bat files
// without shell: true (CVE-2024-27980). A shell would parse the command line,
// so instead we start Node itself with npm's npx-cli.js and an argument array.
// The two layouts below are the ones npm's own shims use (see
// docs/claude-code-facts.md, section 8).
import { spawnSync } from 'node:child_process';
import { commandTokens } from './commands.mjs';

export function npxCliCandidates(execPath, path) {
  const dir = path.dirname(execPath);
  return [
    path.join(dir, 'node_modules', 'npm', 'bin', 'npx-cli.js'), // Windows installer layout
    path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js'), // POSIX prefix layout
  ];
}

export function findNpxCli({ execPath, path, fs }) {
  for (const c of npxCliCandidates(execPath, path)) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch {
      // try the next layout
    }
  }
  return null;
}

// Is a program on PATH? Reads the folders itself (no `which`, no shell).
export function onPath(name, { env, path, fs, platform }) {
  const exts = platform === 'win32' ? (env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  // A relative PATH entry would resolve from the current (target) folder: skip it.
  for (const dir of (env.PATH || '').split(path.delimiter).filter((d) => d && path.isAbsolute(d))) {
    for (const ext of exts) {
      try { if (fs.statSync(path.join(dir, name + ext)).isFile()) return true; } catch { /* next */ }
    }
  }
  return false;
}

// runSkillCommand(cmd, { cwd, execPath, npxCli, platform, spawn }) -> exit status (number).
// The command is checked again here, token by token, before the runner is called.
// With npx-cli.js: run Node with it. Without it, only off Windows: run `npx` itself,
// still with an argument array and no shell (on Windows npx is a .cmd file, which
// Node refuses to spawn without a shell, so there the installer stops instead).
export function runSkillCommand(cmd, { cwd, execPath, npxCli, platform = process.platform, spawn = spawnSync }) {
  const tokens = commandTokens(cmd); // throws on anything unsafe
  const opts = { cwd, stdio: ['ignore', 'inherit', 'inherit'], shell: false, windowsHide: true };
  let r;
  if (npxCli) r = spawn(execPath, [npxCli, ...tokens.slice(1)], opts);
  else if (platform !== 'win32') r = spawn('npx', tokens.slice(1), opts);
  else throw new Error('npx-cli.js was not found next to node.exe; run the RUN commands yourself');
  if (r.error) return 1;
  return typeof r.status === 'number' ? r.status : 1;
}
