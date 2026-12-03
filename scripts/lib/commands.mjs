// Third-party skill commands: the one allow-list pattern, the skills.tsv reader
// and the strict per-token check. The installer and the validator both import
// CMD_RE from here; there is no second copy.

// A skill install command must match this pattern or it is refused. The skills CLI is
// pinned to an exact version (skills@1.10.0, checked with `npm view skills@1.10.0 version`
// on 2026-12-02): digits and dots only, so @latest, ranges and an empty version fail.
export const CMD_RE = /^npx( -y)? skills@(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*) add [A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*(@[A-Za-z0-9][A-Za-z0-9._-]*)?( --skill [A-Za-z0-9][A-Za-z0-9._-]*)?( -g)?( -y)?$/;

export const TSV_HEADER = ['skill', 'source', 'licence', 'install_command', 'why'];

// Every token of an allowed command must also pass this check on its own.
// It is a second line of defence: no shell metacharacter, quote or space can
// reach the process that runs the command.
const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._@/-]*$/;
const FLAGS = new Set(['-y', '-g', '--skill']);

// Split text into lines, accepting LF and CRLF.
export function splitLines(text) {
  const lines = text.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function isAllowedCommand(cmd) {
  return typeof cmd === 'string' && CMD_RE.test(cmd);
}

// Returns the argument array for an allowed command, or throws.
export function commandTokens(cmd) {
  if (!isAllowedCommand(cmd)) throw new Error(`does not match the allowed pattern: '${cmd}'`);
  const tokens = cmd.split(' ');
  for (const t of tokens) {
    if (!FLAGS.has(t) && !TOKEN_RE.test(t)) throw new Error(`unsafe token '${t}' in '${cmd}'`);
  }
  if (tokens[0] !== 'npx') throw new Error(`not an npx command: '${cmd}'`);
  return tokens;
}

// Parse one skills.tsv. Returns { header, rows: [{line, cols}], errors: [string] }.
// Blank lines are skipped. Every non-blank row must have exactly 5 columns.
export function parseSkillsTsv(text, label = 'skills.tsv') {
  const lines = splitLines(text);
  const errors = [];
  const header = lines.length ? lines[0].split('\t') : [];
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === '') continue;
    const cols = line.split('\t');
    if (cols.length !== 5) {
      errors.push(`${label} line ${i + 1}: expected 5 tab-separated columns, found ${cols.length}`);
      continue;
    }
    rows.push({ line: i + 1, cols });
  }
  return { header, rows, errors };
}
