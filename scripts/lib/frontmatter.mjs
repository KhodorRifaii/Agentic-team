// Reads a role file (agents/<role>/agent.md): the flat `key: value` frontmatter this repo
// allows, then the body. Pure functions, no I/O. The generators for other tools read role
// files only through parseAgent, so a malformed file stops them instead of being guessed at.

export class FrontmatterError extends Error {}

// "A, Agent(b, c), D" -> ['A', 'Agent(b, c)', 'D']; commas inside parentheses do not split.
export function splitTools(s) {
  const toks = [];
  let depth = 0;
  let tok = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') { depth--; if (depth < 0) throw new FrontmatterError(`unbalanced parentheses in tools: ${s}`); }
    if (ch === ',' && depth === 0) { if (tok.trim()) toks.push(tok.trim()); tok = ''; continue; }
    tok += ch;
  }
  if (depth !== 0) throw new FrontmatterError(`unbalanced parentheses in tools: ${s}`);
  if (tok.trim()) toks.push(tok.trim());
  return toks;
}

export const unquote = (s) => s.replace(/^(["'])(.*)\1$/, '$2');

// text -> { fm: [[key, raw value, separator]...], data: {name, description, tools, model, effort, maxTurns, ...},
//           body (LF line endings), eol ('\n' or '\r\n') }. A file with any CRLF is treated
//           as CRLF throughout, so mixed line endings do not round-trip exactly.
export function parseAgent(text) {
  if (typeof text !== 'string' || !text) throw new FrontmatterError('empty role file');
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  const lf = text.replace(/\r\n/g, '\n');
  const lines = lf.split('\n');
  if (lines[0] !== '---') throw new FrontmatterError('the role file must start with a --- line');
  const end = lines.indexOf('---', 1);
  if (end === -1) throw new FrontmatterError('the frontmatter has no closing --- line');
  const fm = [];
  const data = Object.create(null); // keys such as `constructor` are plain keys here
  for (const l of lines.slice(1, end)) {
    const m = l.match(/^([A-Za-z][A-Za-z0-9_-]*):(.*)$/);
    if (!m) throw new FrontmatterError(`not a flat "key: value" line: ${l}`);
    const key = m[1];
    const sep = m[2].match(/^[ \t]*/)[0];
    const raw = m[2].slice(sep.length);
    if (key in data) throw new FrontmatterError(`duplicate key: ${key}`);
    fm.push([key, raw, sep]);
    data[key] = unquote(raw.trim());
  }
  if (!data.name) throw new FrontmatterError('the frontmatter has no name');
  data.tools = splitTools(data.tools || '');
  return { fm, data, body: lines.slice(end + 1).join('\n'), eol };
}

// Rebuilds the role file from its parts; for a file with one line-ending style this is
// the exact text parseAgent read, byte for byte.
export function serializeAgent({ fm, body, eol }) {
  const text = ['---', ...fm.map(([k, v, sep = ' ']) => `${k}:${sep}${v}`), '---', body].join('\n');
  return eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
}
