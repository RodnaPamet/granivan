#!/usr/bin/env node
// Roadmap id check: every D, OD, OA, G, fact and step id cited under docs/roadmap/,
// docs/facts/ and docs/decisions/ must resolve to a definition.
//
//   node scripts/roadmap/check-ids.mjs   exit 1 with one line per unresolved id
//
// Where ids are defined:
//   D, OD, OA   the first cell of a table row in docs/roadmap/00-decisions.md
//   G           a "- G<n>." rule in docs/roadmap/02-architecture.md section 11
//   facts       the first cell of a fact-table row (IB-1, MH-24, ...) in docs/facts/,
//               or the "# <ID>" heading of a dated fact file there
//   steps       the Step column of docs/roadmap/05-step-index.md
//   old steps   the "Version 1" column of the "Old step ids" table in docs/roadmap/README.md
//
// Recognition rule for D, OD, OA, G and fact ids: the token anywhere in the text, not
// glued to a letter, digit or hyphen on either side. Fact ids are recognised only for
// prefixes some fact group defines.
//
// Recognition rule for step ids. A token shaped like a step id (0-pre, 5a, 5a0, 8f3,
// 1R, 5H-review, 5H-evidence, and the version-1 shape 5H) counts as a step id only:
//   1. alone inside backticks (`5a0`);
//   2. after the word "Step" or "Steps" (any case), including the rest of a list joined
//      by commas, "and", "or", "to" or an en dash ("Steps 4h, 8a and 8g");
//   3. in a "Depends on" cell of a Steps table, or after "**Depends on.**";
//   4. in the "Binds" cell of a fact row.
// So "24h" in prose is never read as a step id. The phase-shape placeholders NR, Na,
// Nb, NH-review and NH-evidence do not start with a digit and are never step ids.
//
// A version-1 step id that the old-id table maps is accepted only inside the port
// documents (03-port-inflect.md, docs/roadmap/port-inflect/, 04-port-github.md and its
// appendix), the "Old step ids" section of docs/roadmap/README.md, and the old-id table
// and re-mapping paragraph of Step 0-pre in phases/phase-00-foundation.md.
import { join } from 'node:path';
import { REPO_ROOT, read, rowCells, markdownFiles, STEP_TOKEN, STEP_TOKEN_RE } from './lib.mjs';
import { factIdsIn } from './build-facts.mjs';

const GLUE_L = '(?<![\\w-])';
const GLUE_R = '(?![\\w-])';
const SEP = String.raw`(?:\s*,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+or\s+|\s+to\s+|\s*–\s*)`;
const LIST = `${STEP_TOKEN}(?:'s)?(?:${SEP}${STEP_TOKEN}(?:'s)?)*`;
const AFTER_STEP = new RegExp(`\\bsteps?\\s+(${LIST})${GLUE_R}`, 'gi');
const BACKTICK = new RegExp('`(' + STEP_TOKEN + ')`', 'g');
const TOKEN_IN_TEXT = new RegExp(`${GLUE_L}(${STEP_TOKEN})${GLUE_R}`, 'g');

export const PORT_FILES = [
  /^docs\/roadmap\/03-port-inflect\.md$/,
  /^docs\/roadmap\/port-inflect\//,
  /^docs\/roadmap\/04-port-github\.md$/,
];

/** Definitions read from a tree rooted at `root`. */
export function readDefinitions(root) {
  const decisions = read(join(root, 'docs/roadmap/00-decisions.md'));
  const defs = { D: new Set(), OD: new Set(), OA: new Set(), G: new Set(), fact: new Set(), step: new Set(), old: new Set() };
  for (const line of decisions.split('\n')) {
    const c = rowCells(line);
    if (!c) continue;
    // A first cell may define two ids at once ("D14 / D17").
    for (const id of c[0].split(/\s*\/\s*/)) {
      if (/^D\d+$/.test(id)) defs.D.add(id);
      else if (/^OD-\d+$/.test(id)) defs.OD.add(id);
      else if (/^OA-\d+$/.test(id)) defs.OA.add(id);
    }
  }
  const arch = read(join(root, 'docs/roadmap/02-architecture.md'));
  const s11 = arch.slice(arch.indexOf('\n## 11.'), arch.indexOf('\n## 12.'));
  for (const m of s11.matchAll(/^- (G\d+)\./gm)) defs.G.add(m[1]);
  for (const f of markdownFiles(join(root, 'docs/facts'))) {
    const text = read(join(root, 'docs/facts', f));
    for (const id of factIdsIn(text)) defs.fact.add(id);
    // A dated fact file defines its id in its "# <ID>" heading.
    const dated = /^# ([A-Z][A-Z0-9]*-\d+)\s*$/m.exec(text);
    if (dated) defs.fact.add(dated[1]);
  }
  for (const line of read(join(root, 'docs/roadmap/05-step-index.md')).split('\n')) {
    const c = rowCells(line);
    if (c && STEP_TOKEN_RE.test(c[1] ?? '')) defs.step.add(c[1]);
  }
  const readme = read(join(root, 'docs/roadmap/README.md'));
  for (const line of section(readme, '### Old step ids').split('\n')) {
    const c = rowCells(line);
    if (!c || c[0] === 'Version 1') continue;
    for (const m of c[0].matchAll(TOKEN_IN_TEXT)) defs.old.add(m[1]);
  }
  return defs;
}

/** The text of a markdown section from its heading to the next heading of the same or higher level. */
function section(text, heading) {
  const start = text.indexOf(`\n${heading}\n`);
  if (start < 0) return '';
  const level = heading.match(/^#+/)[0].length;
  const rest = text.slice(start + 1);
  const next = new RegExp(`\\n#{1,${level}} `).exec(rest.slice(heading.length));
  return next ? rest.slice(0, heading.length + next.index) : rest;
}

/** Line ranges [from, to] (1-based, inclusive) of a file where version-1 step ids are allowed. */
function oldIdRegions(rel, text) {
  if (PORT_FILES.some((re) => re.test(rel))) return [[1, Infinity]];
  const lines = text.split('\n');
  const range = (startPred, endPred) => {
    const a = lines.findIndex(startPred);
    if (a < 0) return [];
    let b = lines.findIndex((l, i) => i > a && endPred(l));
    if (b < 0) b = lines.length;
    return [[a + 1, b]];
  };
  if (rel === 'docs/roadmap/README.md') {
    return range((l) => l === '### Old step ids', (l) => /^#{1,3} /.test(l));
  }
  if (rel === 'docs/roadmap/phases/phase-00-foundation.md') {
    return range((l) => l.startsWith('**Old step id to new step id.**'), (l) => l.startsWith('**Hardening.**'));
  }
  return [];
}

/** All step-id citations in one line, with the rule that recognised each. */
function stepCitations(line, ctx) {
  const found = [];
  for (const m of line.matchAll(BACKTICK)) found.push(m[1]);
  for (const m of line.matchAll(AFTER_STEP)) {
    for (const t of m[1].matchAll(TOKEN_IN_TEXT)) found.push(t[1]);
  }
  const dep = /\*\*Depends on\.\*\*([^*·]*)/.exec(line);
  if (dep) for (const t of dep[1].matchAll(TOKEN_IN_TEXT)) found.push(t[1]);
  const cells = rowCells(line);
  if (cells && ctx.dependsCol >= 0 && cells.length > ctx.dependsCol) {
    for (const t of cells[ctx.dependsCol].matchAll(TOKEN_IN_TEXT)) found.push(t[1]);
  }
  if (cells && ctx.bindsCol >= 0 && cells.length > ctx.bindsCol) {
    for (const t of cells[ctx.bindsCol].matchAll(TOKEN_IN_TEXT)) found.push(t[1]);
  }
  return [...new Set(found)];
}

export function checkFile(rel, text, defs) {
  const problems = [];
  const factPrefixes = [...new Set([...defs.fact].map((id) => id.replace(/-\d+$/, '')))];
  const idRe = new RegExp(
    `${GLUE_L}(D\\d+|OD-\\d+|OA-\\d+|G\\d+${factPrefixes.length ? '|(?:' + factPrefixes.join('|') + ')-\\d+' : ''})${GLUE_R}`,
    'g',
  );
  const regions = oldIdRegions(rel, text);
  const inRegion = (n) => regions.some(([a, b]) => n >= a && n <= b);
  const ctx = { dependsCol: -1, bindsCol: -1 };
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const n = i + 1;
    const cells = rowCells(line);
    if (cells && cells.includes('Id') && cells.includes('Binds')) ctx.bindsCol = cells.indexOf('Binds');
    if (cells && cells[0] === 'Step' && cells.includes('Depends on')) ctx.dependsCol = cells.indexOf('Depends on');
    if (!cells) ctx.dependsCol = ctx.bindsCol = -1;
    for (const m of line.matchAll(idRe)) {
      const id = m[1];
      const kind = id.startsWith('OD-') ? 'OD' : id.startsWith('OA-') ? 'OA' : /^D\d/.test(id) ? 'D' : /^G\d/.test(id) ? 'G' : 'fact';
      if (!defs[kind].has(id)) problems.push(`${rel}:${n}: ${kind} id ${id} is not defined`);
    }
    for (const id of stepCitations(line, ctx)) {
      if (defs.step.has(id)) continue;
      if (defs.old.has(id) && inRegion(n)) continue;
      if (defs.old.has(id)) problems.push(`${rel}:${n}: version-1 step id ${id} outside the port documents and the old-id table`);
      else problems.push(`${rel}:${n}: step id ${id} is not defined`);
    }
  });
  return problems;
}

export function checkTree(root) {
  const defs = readDefinitions(root);
  const problems = [];
  for (const dir of ['docs/roadmap', 'docs/facts', 'docs/decisions']) {
    for (const f of markdownFiles(join(root, dir))) {
      const rel = `${dir}/${f}`;
      problems.push(...checkFile(rel, read(join(root, rel)), defs));
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = checkTree(process.argv[2] ?? REPO_ROOT);
  for (const p of problems) console.log(p);
  process.exit(problems.length ? 1 : 0);
}
