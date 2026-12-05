// The AGENTS.md team charter and the one-line CLAUDE.md import. Pure functions, no I/O:
// the installer reads the template and roster.json and writes the blocks.
// Marker strings: none contains another, and none contains the /assemble block's markers
// (agentic-team:start / agentic-team:end), so the three blocks can live side by side.

export const CHARTER_MARKERS = { start: 'agentic-team:charter-start', end: 'agentic-team:charter-end' };
export const IMPORT_MARKERS = { start: 'agentic-team:import-start', end: 'agentic-team:import-end' };

// Claude Code reads AGENTS.md itself only when no memory file exists; this import loads it
// when one does. The memory docs say: "Keeping the import never makes Claude read
// `AGENTS.md` twice, whichever Project instructions value you use."
// Built from parts so the repo's e-mail scan does not read a newline escape plus the import as an address.
export const IMPORT_LINE = ['@', 'AGENTS.md'].join('');
// An import path resolves relative to the file holding it, so .claude/CLAUDE.md needs ../.
export const importLine = (relPath = 'AGENTS.md') => ['@', relPath].join('');
export const importBlock = (relPath = 'AGENTS.md') => `<!-- ${IMPORT_MARKERS.start} -->\n${importLine(relPath)}\n<!-- ${IMPORT_MARKERS.end} -->\n`;
export const IMPORT_BLOCK = importBlock();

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

// True when CLAUDE.md already imports AGENTS.md on a line of its own (`@AGENTS.md` or
// `@./AGENTS.md`), outside fenced blocks and HTML comments, which Claude Code skips or strips.
// Deliberately narrow: a false hit would leave the charter unloaded, while a miss adds a
// second import of the same file. The docs do not say whether two imports in one file load
// it twice (UNVERIFIED), but that costs context only. So an inline mention in prose (also an
// import for Claude Code) does not count, and the block is added.
export function hasManualImport(text, relPath = 'AGENTS.md') {
  const want = new Set([importLine(relPath), importLine(`./${relPath}`)]);
  let fence = null;
  let comment = false;
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    let l = raw.trim();
    if (!comment) {
      const f = l.match(/^(`{3,}|~{3,})(.*)$/);
      if (f) {
        // a closing fence uses the same character, is at least as long, and has no info text
        if (fence === null) fence = f[1];
        else if (f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null;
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
    if (want.has(rest.trim())) return true;
  }
  return false;
}
