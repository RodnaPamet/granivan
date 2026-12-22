// The CLAUDE.md files (02-architecture §13.5). The root one holds the index of the
// global rules of §11, the working agreements and the commands, and stays at or under
// 300 lines. Each index row names what enforces its rule today (a test file, a lint
// rule turned on in eslint.config.mjs, a CI job) or the step that will. A nested
// CLAUDE.md names the rules that bind its directory and points back at the root.
// A skill under .claude/skills/ holds no rule of its own; it points at one.
import { posix } from 'node:path';
import * as ts from 'typescript';
import { isTestFile } from '../../../scripts/ci/lib/population.ts';
import { STEP_TOKEN } from './guard-names.ts';

export const ROOT_CLAUDE_MD = 'CLAUDE.md';
export const MAX_ROOT_LINES = 300;
export const INDEX_HEADING = '## G-rule index';

/** The directories the step prompt asks a CLAUDE.md of (plus py/core, soak-frozen by G42 like packages/core). */
export const NESTED_DIRECTORIES: readonly string[] = [
  'apps/desk',
  'services/executor',
  'services/validator',
  'packages/ledger',
  'packages/core',
  'py/broker_ibkr',
  'py/broker_alpaca',
  'py/core',
];

/**
 * Rules no file in the repository can show, so review holds them, and their index
 * row may say "held by review, no guard". G34 is how work is split into pull requests
 * and sessions. Adding an id here is a decision for the owner, not a way to clear a
 * failing row.
 */
export const REVIEW_HELD: ReadonlySet<string> = new Set(['G34']);
export const REVIEW_HELD_PHRASE = 'held by review, no guard';

const NOT_YET = 'not yet enforced';
const STEP_ID = new RegExp(`^${STEP_TOKEN}$`);
const G_ID = /(?<![\w-])G(\d+)(?![\w-])/g;

/** Lines in a text, as an editor counts them: a final newline does not start a line. */
export function lineCount(text: string): number {
  if (text === '') return 0;
  const parts = text.split('\n').length;
  return text.endsWith('\n') ? parts - 1 : parts;
}

export function capProblems(file: string, text: string, max = MAX_ROOT_LINES): string[] {
  const n = lineCount(text);
  return n > max ? [`${file} has ${n} lines; the cap is ${max}. Move a rule into the CLAUDE.md of the directory it binds.`] : [];
}

/**
 * The global rules of 02-architecture §11, in the order written: id to text. A rule is
 * a line "- G<n>. ..." and the indented lines that continue it. The section runs from
 * "## 11." to "## 12.", as scripts/roadmap/check-ids.mjs reads it.
 */
export function globalRules(architecture: string): Map<string, string> {
  const start = architecture.indexOf('\n## 11.');
  const end = architecture.indexOf('\n## 12.', start + 1);
  if (start < 0 || end < 0) throw new Error('02-architecture.md has no section 11 ending at section 12');
  const rules = new Map<string, string>();
  let current: string | undefined;
  for (const line of architecture.slice(start, end).split('\n')) {
    const m = /^- (G\d+)\.\s*(.*)$/.exec(line);
    if (m !== null) {
      current = m[1] as string;
      rules.set(current, m[2] as string);
    } else if (current !== undefined && /^\s+\S/.test(line)) {
      rules.set(current, `${rules.get(current) ?? ''} ${line.trim()}`);
    } else {
      current = undefined;
    }
  }
  return rules;
}

/** Step ids defined by the Step column of docs/roadmap/05-step-index.md. */
export function stepIds(stepIndex: string): Set<string> {
  const ids = new Set<string>();
  for (const line of stepIndex.split('\n')) {
    const cells = tableCells(line);
    const step = cells?.[1];
    if (step !== undefined && STEP_ID.test(step)) ids.add(step);
  }
  return ids;
}

/**
 * The lint rules eslint.config.mjs turns on at "error" (or 2), anywhere in a `rules`
 * object of the config. Read from the syntax tree, not by matching text, so a rule id
 * in a comment, or one set to "off" or "warn", is not counted.
 */
export function errorLintRules(configText: string): Set<string> {
  const source = ts.createSourceFile('eslint.config.mjs', configText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const keyOf = (name: ts.PropertyName): string | undefined =>
    ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name) ? name.text : undefined;
  const isError = (value: ts.Expression): boolean => {
    if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) return value.text === 'error';
    if (ts.isNumericLiteral(value)) return value.text === '2';
    if (ts.isArrayLiteralExpression(value)) {
      const first = value.elements[0];
      return first !== undefined && !ts.isSpreadElement(first) && isError(first);
    }
    return false;
  };
  const on = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && keyOf(node.name) === 'rules' && ts.isObjectLiteralExpression(node.initializer)) {
      for (const p of node.initializer.properties) {
        if (!ts.isPropertyAssignment(p)) continue;
        const id = keyOf(p.name);
        if (id !== undefined && isError(p.initializer)) on.add(id);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return on;
}

/** What an index row may name, read from the repository. */
export interface IndexContext {
  /** §11's rule ids, in order. */
  readonly ruleIds: readonly string[];
  readonly steps: ReadonlySet<string>;
  /** Every file git lists. */
  readonly files: ReadonlySet<string>;
  /** Rules eslint.config.mjs turns on at error. */
  readonly lintRules: ReadonlySet<string>;
  /** Rule names eslint-rules/index.js registers (without the `local/` prefix). */
  readonly localRules: ReadonlySet<string>;
  /** Workflow file name (ci.yml) to its job ids. */
  readonly jobs: ReadonlyMap<string, ReadonlySet<string>>;
}

function tableCells(line: string): string[] | undefined {
  const t = line.trim();
  if (!t.startsWith('|') || !t.endsWith('|') || t.length < 2) return undefined;
  return t.slice(1, -1).split('|').map((c) => c.trim());
}

/** The lines of the index section: after INDEX_HEADING, up to the next heading of level 1 or 2. */
export function indexSection(markdown: string): string[] | undefined {
  const lines = markdown.split('\n');
  const at = lines.findIndex((l) => l.trim() === INDEX_HEADING);
  if (at < 0) return undefined;
  const rest = lines.slice(at + 1);
  const next = rest.findIndex((l) => /^#{1,2} /.test(l));
  return next < 0 ? rest : rest.slice(0, next);
}

const isTest = (file: string): boolean => isTestFile('jest', file) || isTestFile('pytest', file);

/** The problems with one row's "Enforced by" cell. */
function enforcementProblems(id: string, cell: string, ctx: IndexContext): string[] {
  const problems: string[] = [];
  let references = 0;
  for (const m of cell.matchAll(/(?:\b(lint|job)\s+)?`([^`]*)`/g)) {
    references += 1;
    const kind = m[1];
    const name = m[2] as string;
    if (kind === 'lint') {
      if (!ctx.lintRules.has(name)) problems.push(`${id}: lint \`${name}\` is not turned on at "error" in eslint.config.mjs`);
      if (name.startsWith('local/') && !ctx.localRules.has(name.slice('local/'.length))) {
        problems.push(`${id}: lint \`${name}\` is not a rule of eslint-rules/index.js`);
      }
    } else if (kind === 'job') {
      const [file, job, ...extra] = name.split(':');
      if (file === undefined || job === undefined || extra.length > 0 || file === '' || job === '') {
        problems.push(`${id}: job \`${name}\` is not written as <workflow file>:<job id>`);
      } else if (!ctx.jobs.has(file)) {
        problems.push(`${id}: job \`${name}\`: .github/workflows/${file} is not a workflow git lists`);
      } else if (!(ctx.jobs.get(file) as ReadonlySet<string>).has(job)) {
        problems.push(`${id}: job \`${name}\`: .github/workflows/${file} has no job "${job}"`);
      }
    } else if (!ctx.files.has(name)) {
      problems.push(`${id}: \`${name}\` is not a file git lists`);
    } else if (!isTest(name)) {
      problems.push(`${id}: \`${name}\` is not a test file; name a test, a lint rule or a CI job`);
    }
  }

  // A clause with a bad step is reported once, as itself, not again as naming nothing.
  let clauses = 0;
  const lower = cell.toLowerCase();
  for (let at = lower.indexOf(NOT_YET); at >= 0; at = lower.indexOf(NOT_YET, at + NOT_YET.length)) {
    clauses += 1;
    const after = cell.slice(at + NOT_YET.length);
    const m = /^, Step ([^\s;,)]+?)\.?(?=[\s;,)]|$)/.exec(after);
    if (m === null) {
      problems.push(`${id}: "${NOT_YET}" must be followed by ", Step <id>" naming the step that will enforce it`);
      continue;
    }
    const step = m[1] as string;
    if (!STEP_ID.test(step) || !ctx.steps.has(step)) {
      problems.push(`${id}: Step ${step} is not a step of docs/roadmap/05-step-index.md`);
    }
  }

  const held = lower.includes(REVIEW_HELD_PHRASE);
  if (held && !REVIEW_HELD.has(id)) {
    problems.push(`${id}: only ${[...REVIEW_HELD].join(', ')} may say "${REVIEW_HELD_PHRASE}"; name a test, a lint rule, a CI job or a step`);
  }
  if (references === 0 && clauses === 0 && !(held && REVIEW_HELD.has(id))) {
    problems.push(`${id}: names no test, lint rule or CI job, and no "${NOT_YET}, Step <id>"`);
  }
  return problems;
}

/**
 * The problems with the index of the root CLAUDE.md: every rule of §11 has exactly one
 * row, in §11's order, and each row's last cell resolves.
 */
export function indexProblems(markdown: string, ctx: IndexContext): string[] {
  const section = indexSection(markdown);
  if (section === undefined) return [`${ROOT_CLAUDE_MD} has no "${INDEX_HEADING}" section`];
  const problems: string[] = [];
  const rows: { id: string; cells: string[] }[] = [];
  for (const line of section) {
    const cells = tableCells(line);
    if (cells === undefined || !/^G/.test(cells[0] ?? '')) continue;
    const id = cells[0] as string;
    if (!/^G\d+$/.test(id)) {
      problems.push(`index row "${id}" does not start with a rule id`);
      continue;
    }
    rows.push({ id, cells });
  }

  const known = new Set(ctx.ruleIds);
  const counts = new Map<string, number>();
  for (const { id } of rows) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const id of ctx.ruleIds) {
    const n = counts.get(id) ?? 0;
    if (n === 0) problems.push(`${id} is not in the index`);
    if (n > 1) problems.push(`${id} appears ${n} times in the index`);
  }
  for (const id of counts.keys()) if (!known.has(id)) problems.push(`${id} is in the index but is not a rule of 02-architecture §11`);
  const order = rows.map((r) => r.id).filter((id, i, all) => known.has(id) && all.indexOf(id) === i);
  if (problems.length === 0 && order.join(',') !== ctx.ruleIds.join(',')) problems.push('the index rows are not in the order of 02-architecture §11');

  for (const { id, cells } of rows) {
    if (cells.length !== 3) {
      problems.push(`${id}: a row has ${cells.length} cells; it needs three: id, the rule in one line, what enforces it`);
      continue;
    }
    if ((cells[1] as string) === '') problems.push(`${id}: the rule cell is empty`);
    problems.push(...enforcementProblems(id, cells[2] as string, ctx));
  }
  return problems;
}

/** The G ids a text cites. */
export function citedRules(text: string): Set<string> {
  return new Set([...text.matchAll(G_ID)].map((m) => `G${m[1] as string}`));
}

/**
 * The rules whose §11 text names a directory, by a path written in backticks
 * (`services/executor`) or a glob of them (`py/broker_*`). A directory's CLAUDE.md must
 * cite every one.
 */
export function rulesNaming(dir: string, rules: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  for (const [id, text] of rules) {
    for (const m of text.matchAll(/`([a-z][\w.-]*(?:\/[\w.*-]+)+)\/?`/g)) {
      const path = m[1] as string;
      const hit = path.endsWith('*') ? dir.startsWith(path.slice(0, -1)) && !dir.slice(path.length - 1).includes('/') : dir === path;
      if (hit) {
        out.push(id);
        break;
      }
    }
  }
  return out;
}

/** Every markdown link target a text holds, as written. */
function linkTargets(text: string): string[] {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1] as string);
}

/** The problems with the CLAUDE.md of directory `dir`. */
export function nestedProblems(dir: string, text: string, rules: ReadonlyMap<string, string>): string[] {
  const file = `${dir}/CLAUDE.md`;
  const problems: string[] = [];
  const cited = citedRules(text);
  for (const id of cited) if (!rules.has(id)) problems.push(`${file} cites ${id}, which 02-architecture §11 does not define`);
  for (const id of rulesNaming(dir, rules)) {
    if (!cited.has(id)) problems.push(`${file} does not cite ${id}, whose text in 02-architecture §11 names ${dir}`);
  }
  const toRoot = linkTargets(text).some((t) => posix.normalize(posix.join(dir, t.split('#')[0] as string)) === ROOT_CLAUDE_MD);
  if (!toRoot) problems.push(`${file} does not link to the root ${ROOT_CLAUDE_MD}, which holds the index`);
  return problems;
}

/** The directories of NESTED_DIRECTORIES whose CLAUDE.md git does not list. */
export function missingNestedProblems(files: ReadonlySet<string>): string[] {
  return NESTED_DIRECTORIES.filter((d) => !files.has(`${d}/CLAUDE.md`)).map((d) => `${d} has no CLAUDE.md naming the rules that bind it`);
}

/** The problems with one .claude/skills/<name>/SKILL.md. */
export function skillProblems(rel: string, text: string, rules: ReadonlyMap<string, string>): string[] {
  const name = rel.split('/')[2] ?? '';
  const problems: string[] = [];
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (front === null) {
    problems.push(`${rel} has no front matter between "---" lines`);
  } else {
    const head = front[1] as string;
    const named = /^name:\s*(\S+)\s*$/m.exec(head)?.[1];
    if (named !== name) problems.push(`${rel}: front matter name is ${named === undefined ? 'missing' : `"${named}"`}; it must be "${name}", its directory`);
    if (!/^description:\s*\S/m.test(head)) problems.push(`${rel}: front matter has no description`);
  }
  const cited = citedRules(text);
  for (const id of cited) if (!rules.has(id)) problems.push(`${rel} cites ${id}, which 02-architecture §11 does not define`);
  if (cited.size === 0 && !text.includes(ROOT_CLAUDE_MD)) {
    problems.push(`${rel} points at no G rule and no CLAUDE.md line; a skill holds no rule of its own`);
  }
  return problems;
}
