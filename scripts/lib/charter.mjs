// The AGENTS.md team charter and the one-line CLAUDE.md import. Pure functions, no I/O:
// the installer reads the template and roster.json and writes the blocks.
// Marker strings: none contains another, and none contains the /assemble block's markers
// (agentic-team:start / agentic-team:end), so the three blocks can live side by side.

export const CHARTER_MARKERS = { start: 'agentic-team:charter-start', end: 'agentic-team:charter-end' };
export const IMPORT_MARKERS = { start: 'agentic-team:import-start', end: 'agentic-team:import-end' };

// Claude Code reads AGENTS.md itself only when there is no CLAUDE.md; this import loads it
// in both cases, and the memory docs say the import never loads it twice.
// Built from parts so the repo's e-mail scan does not read a newline escape plus the import as an address.
export const IMPORT_LINE = ['@', 'AGENTS.md'].join('');
export const IMPORT_BLOCK = `<!-- ${IMPORT_MARKERS.start} -->\n${IMPORT_LINE}\n<!-- ${IMPORT_MARKERS.end} -->\n`;

const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim();

// template: text of templates/agents-md.md; roles: roster.json entries of the installed roles.
export function buildCharter(template, roles) {
  if (!template.includes('{{ROLES}}')) throw new Error('the charter template has no {{ROLES}} placeholder');
  const rows = [
    '| Role | Job | Edits code | Instructions file |',
    '|---|---|---|---|',
    ...roles.map((r) => `| \`${r.name}\` | ${cell(r.job)} | ${r.edits_code ? 'yes' : 'no'} | \`.claude/agents/${r.name}.md\` |`),
  ];
  return template.replace(/\r\n/g, '\n').split('{{ROLES}}').join(rows.join('\n'));
}

// True when CLAUDE.md already imports AGENTS.md: an `@AGENTS.md` (or `@./AGENTS.md`) token
// outside fenced blocks and code spans. Claude Code imports such a token anywhere in the
// text and skips the ones in code, so those do not count.
export function hasManualImport(text) {
  let fence = null;
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const l = raw.trim();
    const f = l.match(/^(`{3,}|~{3,})/);
    if (f) {
      if (fence === null) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence === null && /(^|\s)@(\.\/)?AGENTS\.md(?=\s|$)/.test(l.replace(/(`+)[^`]*?\1/g, ' '))) return true;
  }
  return false;
}
