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
  const markers = [CHARTER_MARKERS.start, CHARTER_MARKERS.end, IMPORT_MARKERS.start, IMPORT_MARKERS.end, 'agentic-team:start', 'agentic-team:end'];
  for (const r of roles) if (markers.some((m) => `${r.name} ${r.job}`.includes(m))) throw new Error(`role ${r.name}: its job text holds a block marker`);
  const rows = [
    '| Role | Job | Edits code | Instructions file |',
    '|---|---|---|---|',
    ...roles.map((r) => `| \`${r.name}\` | ${cell(r.job)} | ${r.edits_code ? 'yes' : 'no'} | \`.claude/agents/${r.name}.md\` |`),
  ];
  return template.replace(/\r\n/g, '\n').split('{{ROLES}}').join(rows.join('\n'));
}

// True when CLAUDE.md already imports AGENTS.md: an `@AGENTS.md` (or `@./AGENTS.md`) token
// outside fenced blocks, code spans and HTML comments. Claude Code imports such a token
// anywhere in the text ("`@README` outside backticks imports the file"), skips the ones in
// code, and strips block-level HTML comments, so those do not count.
export function hasManualImport(text) {
  let fence = null;
  let comment = false;
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    let l = raw.trim();
    if (!comment) {
      const f = l.match(/^(`{3,}|~{3,})/);
      if (f) {
        if (fence === null) fence = f[1][0];
        else if (f[1][0] === fence) fence = null;
        continue;
      }
      if (fence !== null) continue;
    }
    // drop HTML comments, including one that started on an earlier line
    let rest = '';
    while (l) {
      if (comment) {
        const e = l.indexOf('-->');
        if (e === -1) { l = ''; break; }
        comment = false;
        l = l.slice(e + 3);
      } else {
        const b = l.indexOf('<!--');
        if (b === -1) { rest += l; break; }
        rest += `${l.slice(0, b)} `;
        comment = true;
        l = l.slice(b + 4);
      }
    }
    if (/(^|\s)@(\.\/)?AGENTS\.md(?=\s|$)/.test(rest.replace(/(`+)[^`]*?\1/g, ' '))) return true;
  }
  return false;
}
