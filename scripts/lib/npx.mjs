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

// runSkillCommand(cmd, { cwd, execPath, npxCli, spawn }) -> exit status (number).
// The command is checked again here, token by token, before the runner is called.
export function runSkillCommand(cmd, { cwd, execPath, npxCli, spawn = spawnSync }) {
  const tokens = commandTokens(cmd); // throws on anything unsafe
  const args = [npxCli, ...tokens.slice(1)];
  const r = spawn(execPath, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'], shell: false, windowsHide: true });
  if (r.error) return 1;
  return typeof r.status === 'number' ? r.status : 1;
}
