// Optional memory mode: the team's shared state (board, decisions, lessons, briefs,
// plans) lives in a folder outside .agentic-team/, for example inside an Obsidian vault.
// .agentic-team/memory.json holds {"version":1,"memoryDir":"<absolute path>"}; without
// it the state folder is .agentic-team/ (state files and flow unchanged). Every function takes an env with
// fs, path and platform (see paths.mjs) so the Windows rules are testable anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { guard, checkTarget, components, isLink, samePath, Refusal } from './paths.mjs';

export const MEMORY_FILE = 'memory.json';
// What lives in the state folder. shared/, bin/, prompts/ and memory.json stay in .agentic-team/.
export const STATE_ITEMS = ['board.md', 'decisions.md', 'lessons', 'briefs', 'plans'];

const inside = (root, p, env) => {
  const r = env.path.relative(root, p);
  return r === '' || (!r.startsWith('..') && !env.path.isAbsolute(r));
};

// Checks a memory folder before anything is written. Returns the absolute path.
// ctx: { project, teamDir, srcDirs: [repo or plugin folders], homedir }.
// Refuses: a relative path in memory.json, the file system or drive root, the home
// folder, the project folder, .agentic-team/ (or anything inside it), the repo or
// plugin folder, any .obsidian component, a path that exists but is not a folder, a
// link or a folder under a link (up to the home folder or the root), Windows bad names,
// and a missing parent folder.
export function checkMemoryDir(dir, ctx, env) {
  if (typeof dir !== 'string' || !dir.trim()) throw new Refusal('the memory folder is empty');
  const abs = env.path.resolve(dir);
  const { project, teamDir, srcDirs = [], homedir } = ctx;
  if (env.path.parse(abs).root === abs) throw new Refusal(`refusing the file system or drive root as the memory folder: ${abs}`);
  if (homedir && samePath(abs, homedir, env)) throw new Refusal(`refusing the home folder itself as the memory folder: ${abs} (use a folder inside it)`);
  if (project && samePath(abs, project, env)) throw new Refusal(`refusing the project folder itself as the memory folder: ${abs} (use a separate folder)`);
  if (teamDir && (samePath(abs, teamDir, env) || inside(teamDir, abs, env))) throw new Refusal(`refusing .agentic-team/ or a folder inside it as the memory folder: ${abs}`);
  for (const s of srcDirs) if (s && (samePath(abs, s, env) || inside(s, abs, env))) throw new Refusal(`refusing the repo or plugin folder as the memory folder: ${abs}`);
  if (project && inside(abs, project, env)) throw new Refusal(`refusing a memory folder that contains the project folder: ${abs} (use a separate folder)`);
  if (project && inside(project, abs, env)) throw new Refusal(`refusing a memory folder inside the project folder: ${abs} (use a folder outside the project, for example in your vault)`);
  if (components(abs, env).some((c) => c.toLowerCase() === '.obsidian')) throw new Refusal(`refusing a path inside an .obsidian folder (Obsidian's own settings): ${abs}`);
  checkTarget(abs, env); // Windows bad names, and the folder itself being a link
  guard(abs, homedir ? [homedir] : [], env); // no link or file anywhere above it, up to home or root
  let st = null;
  try { st = env.fs.lstatSync(abs); } catch (e) { if (!e || (e.code !== 'ENOENT' && e.code !== 'ENOTDIR')) throw e; }
  if (st && !st.isDirectory()) throw new Refusal(`the memory folder exists but is not a folder: ${abs}`);
  if (st) {
    let vault = null;
    try { vault = env.fs.lstatSync(env.path.join(abs, '.obsidian')); } catch { vault = null; }
    if (vault) throw new Refusal(`refusing the vault root as the memory folder: ${abs} (it has an .obsidian folder; that is the vault root, use a subfolder such as ${env.path.join(abs, 'Agentic-team')})`);
  }
  if (!st) {
    let pst = null;
    try { pst = env.fs.lstatSync(env.path.dirname(abs)); } catch { pst = null; }
    if (!pst || !pst.isDirectory()) throw new Refusal(`the parent of the memory folder does not exist: ${env.path.dirname(abs)} (create it first, or check the path for a typo; only the last folder is created)`);
  }
  return abs;
}

// Parses memory.json text. Returns the memoryDir, or throws a Refusal.
export function parseMemoryJson(text, file) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Refusal(`${file} is not valid JSON; fix or delete it (the team will not fall back to .agentic-team/ while it exists)`); }
  const keys = j && typeof j === 'object' && !Array.isArray(j) ? Object.keys(j).sort().join(',') : '';
  if (keys !== 'memoryDir,version' || j.version !== 1 || typeof j.memoryDir !== 'string' || !j.memoryDir) {
    throw new Refusal(`${file} must be exactly {"version":1,"memoryDir":"<absolute path>"}`);
  }
  return j.memoryDir;
}

export function memoryJson(dir) {
  return `${JSON.stringify({ version: 1, memoryDir: dir })}\n`;
}

// The state folder for a project: memoryDir from .agentic-team/memory.json, or
// .agentic-team/ itself when there is no memory.json. A broken memory.json, or a
// memoryDir that is relative, missing, a file or a link, is refused, never skipped.
export function resolveStateDir(teamDir, env) {
  const file = env.path.join(teamDir, MEMORY_FILE);
  let text;
  try { text = env.fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e && e.code === 'ENOENT') return { dir: teamDir, memory: false };
    throw e;
  }
  const dir = parseMemoryJson(text, file);
  if (!env.path.isAbsolute(dir)) throw new Refusal(`memoryDir in ${file} must be an absolute path: ${dir}`);
  if (components(dir, env).some((c) => c.toLowerCase() === '.obsidian')) throw new Refusal(`memoryDir in ${file} is inside an .obsidian folder: ${dir}`);
  let st;
  try { st = env.fs.lstatSync(dir); } catch { throw new Refusal(`the memory folder in ${file} does not exist: ${dir} (restore it or fix memory.json)`); }
  if (isLink(dir, env)) throw new Refusal(`the memory folder in ${file} is a link: ${dir}`);
  if (!st.isDirectory()) throw new Refusal(`the memory folder in ${file} is not a folder: ${dir}`);
  return { dir, memory: true };
}

// YAML properties written once when a state file is created in memory mode.
export function frontmatter(props) {
  const lines = ['---'];
  for (const [k, v] of Object.entries(props)) {
    if (Array.isArray(v)) { lines.push(`${k}:`); for (const x of v) lines.push(`  - ${x}`); } else lines.push(`${k}: ${v}`);
  }
  lines.push('---', '');
  return lines.join('\n');
}

// Another team memory folder with the same name inside the same vault makes
// [[<folder>/briefs/T1]] links ambiguous. Looks from the memory folder's parent up to the
// nearest folder holding .obsidian (the vault root); without a vault, only the parent's children.
// Returns the clashing path or null. Never throws.
export function findNameClash(memDir) {
  try {
    const name = path.basename(memDir).toLowerCase();
    const parent = path.dirname(memDir);
    let root = parent;
    for (let d = parent; ; d = path.dirname(d)) {
      if (fs.existsSync(path.join(d, '.obsidian'))) { root = d; break; }
      if (path.dirname(d) === d) break;
    }
    const looksLikeMemory = (p) => fs.existsSync(path.join(p, 'board.md')) || fs.existsSync(path.join(p, 'briefs'));
    const self = path.resolve(memDir).toLowerCase();
    let seen = 0;
    const walk = (dir, depth) => {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
        const p = path.join(dir, e.name);
        if (++seen > 5000) return null;
        if (e.name.toLowerCase() === name && path.resolve(p).toLowerCase() !== self && looksLikeMemory(p)) return p;
        if (depth < 8 && root !== parent) { const hit = walk(p, depth + 1); if (hit) return hit; }
      }
      return null;
    };
    return walk(root, 0);
  } catch { return null; }
}
