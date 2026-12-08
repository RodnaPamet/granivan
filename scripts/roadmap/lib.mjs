// Shared helpers for the roadmap scripts. Node built-ins only.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function read(path) {
  return readFileSync(path, 'utf8');
}

/** Split one markdown table row into trimmed cells. Returns null for a non-row. */
export function rowCells(line) {
  const t = line.trim();
  if (!t.startsWith('|') || !t.endsWith('|')) return null;
  return t.slice(1, -1).split('|').map((c) => c.trim());
}

export function isSeparatorRow(cells) {
  return cells.every((c) => /^:?-{3,}:?$/.test(c));
}

/** Every markdown file under a directory, sorted, as paths relative to `base`. */
export function markdownFiles(dir, base = dir) {
  let out = [];
  let entries;
  try {
    entries = readdirSync(dir).sort();
  } catch {
    return out;
  }
  for (const name of entries) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out = out.concat(markdownFiles(p, base));
    else if (name.endsWith('.md')) out.push(relative(base, p));
  }
  return out;
}

/**
 * The shape of a current step id: `0-pre`, `<phase>R`, `<phase>H-review`,
 * `<phase>H-evidence`, or `<phase>` + one letter + an optional digit (`5a`, `5a0`,
 * `8f3`). A version-1 id may also be `<phase>H` (`5H`). Phase is 0 to 19.
 */
export const STEP_TOKEN = String.raw`(?:0-pre|(?:1[0-9]|[0-9])(?:H-review|H-evidence|R|H|[a-z][0-9]?))`;
export const STEP_TOKEN_RE = new RegExp(`^${STEP_TOKEN}$`);
