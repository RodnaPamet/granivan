// G33: the similarity scan covers every copyleft or unlicensed repository that
// docs/roadmap/04-port-github.md names in a licence column, names nothing the docs do
// not, and runs only on a schedule or by hand, with no secret but the workflow's token.
import type { SimilaritySources } from '../../../scripts/ci/lib/similarity.ts';
import { UNRESOLVED } from '../../../scripts/ci/lib/similarity.ts';
import { triggersOf } from './workflows.ts';

/** A licence cell that reads GPL, AGPL or LGPL, or no licence in any of the docs' words. */
export const COPYLEFT_OR_NONE = /\b[AL]?GPL|\bnone\b|\bno licen[cs]e|NOASSERTION|\bunlicen[cs]ed\b|all rights reserved/i;

export interface LicenceRow {
  readonly line: number;
  readonly licence: string;
  /** The licence cell and the cells that name the repository (From, What, Where). */
  readonly subject: string;
}

function cells(line: string): string[] {
  const t = line.trim();
  const inner = t.slice(1, t.endsWith('|') ? -1 : undefined);
  return inner.split(/(?<!\\)\|/).map((c) => c.trim());
}

const SUBJECT_HEADERS = /^(from|what|where|repository)$/i;

/**
 * Every row, of every table in the markdown, whose licence column matches
 * COPYLEFT_OR_NONE. A table with no column naming a repository (the licence rules
 * table) has no rows to cover.
 */
export function copyleftLicenceRows(markdown: string): LicenceRow[] {
  const rows: LicenceRow[] = [];
  let header: string[] | null = null;
  let fenced = false;
  markdown.split('\n').forEach((raw, i) => {
    if (/^\s*(```|~~~)/.test(raw)) fenced = !fenced;
    if (fenced || !raw.trim().startsWith('|')) {
      header = null;
      return;
    }
    const row = cells(raw);
    if (header === null) {
      header = row;
      return;
    }
    if (row.every((c) => /^:?-{3,}:?$/.test(c))) return;
    const licenceAt = header.findIndex((h) => /^licen[cs]e$/i.test(h));
    const subjectAt = header.flatMap((h, j) => (SUBJECT_HEADERS.test(h) ? [j] : []));
    if (licenceAt < 0 || subjectAt.length === 0) return;
    const licence = row[licenceAt] ?? '';
    if (!COPYLEFT_OR_NONE.test(licence)) return;
    rows.push({ line: i + 1, licence, subject: [licence, ...subjectAt.map((j) => row[j] ?? '')].join(' | ') });
  });
  return rows;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * The name occurs in the text as a whole name, matched as written: not inside a longer
 * name (`x/gpl-fork`, `x/gpl.v2`), though a sentence's full stop may follow it.
 */
export const mentions = (text: string, name: string): boolean =>
  new RegExp(`(?<![A-Za-z0-9_.-])${escape(name)}(?![A-Za-z0-9_-]|\\.[A-Za-z0-9_])`).test(text);

/** Every name an entry of the sources file answers to. */
export function listedNames(config: SimilaritySources): string[] {
  return [
    ...config.sources.flatMap((s) => [...(s.repository === UNRESOLVED ? [] : [s.repository]), ...s.namedAs]),
    ...config.excluded.flatMap((x) => [x.name, ...x.namedAs]),
  ];
}

/** One message per copyleft or unlicensed licence-column row that names nothing the sources file lists. */
export function uncoveredRows(file: string, markdown: string, config: SimilaritySources): string[] {
  const names = listedNames(config);
  return copyleftLicenceRows(markdown)
    .filter((r) => !names.some((n) => mentions(r.subject, n)))
    .map((r) => `${file}:${r.line}: the licence column reads "${r.licence}", and the row names no source or exclusion`);
}

/** One message per name in the sources file that the docs never write. */
export function unknownNames(config: SimilaritySources, docs: string): string[] {
  return listedNames(config)
    .filter((n) => !mentions(docs, n))
    .map((n) => `deploy/similarity-sources.yaml: "${n}" is not named, as written, in 04-port-github.md or its appendix`);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

const EXPRESSION = /\$\{\{([\s\S]*?)\}\}/g;
const SECRET_REF = /\bsecrets\b(?:\s*\.\s*([A-Za-z0-9_-]+)|\s*\[\s*['"]([^'"]+)['"]\s*\])?/g;

/**
 * Every expression in the parsed document: each `${{ ... }}` in a string value, and a
 * whole `if:` value, which GitHub reads as an expression without the braces. Comments
 * are gone after parsing, so prose about secrets is not read.
 */
function expressionsIn(node: unknown, key = ''): string[] {
  if (Array.isArray(node)) return node.flatMap((v) => expressionsIn(v));
  if (isObj(node)) return Object.entries(node).flatMap(([k, v]) => expressionsIn(v, k));
  if (typeof node !== 'string') return [];
  const braced = [...node.matchAll(EXPRESSION)].map((m) => m[1] ?? '');
  return key === 'if' && braced.length === 0 ? [node] : braced;
}

/** Every `secrets` key in the document (`secrets: inherit` on a reusable-workflow call, say). */
function secretsKeys(node: unknown, where: string): string[] {
  if (Array.isArray(node)) return node.flatMap((v, i) => secretsKeys(v, `${where}[${i}]`));
  if (!isObj(node)) return [];
  return Object.entries(node).flatMap(([k, v]) => {
    const at = where === '' ? k : `${where}.${k}`;
    return k === 'secrets' ? [at] : secretsKeys(v, at);
  });
}

const WEEKLY = /^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+([0-7]|sun|mon|tue|wed|thu|fri|sat)$/i;

/**
 * The scheduled-only rules for a workflow that reaches outside this repository: weekly
 * schedule and workflow_dispatch triggers and nothing else, no secret but GITHUB_TOKEN,
 * exactly the permissions it is given, and a timeout on every job.
 */
export function scheduledOnlyProblems(
  file: string,
  doc: Obj,
  permissions: Readonly<Record<string, string>>,
): string[] {
  const problems: string[] = [];
  const triggers = triggersOf(doc);
  for (const t of triggers) {
    if (t !== 'schedule' && t !== 'workflow_dispatch') problems.push(`${file}: triggered on ${t}; only schedule and workflow_dispatch are allowed`);
  }
  if (!triggers.includes('workflow_dispatch')) problems.push(`${file}: no workflow_dispatch trigger`);
  const on = isObj(doc['on']) ? doc['on'] : {};
  const schedule = Array.isArray(on['schedule']) ? on['schedule'] : [];
  const crons = schedule.map((s) => (isObj(s) ? String(s['cron'] ?? '') : ''));
  if (crons.length !== 1 || !WEEKLY.test((crons[0] ?? '').trim())) {
    problems.push(`${file}: the schedule must be one weekly cron (minute hour * * weekday), not ${JSON.stringify(crons)}`);
  }
  for (const expression of expressionsIn(doc)) {
    for (const m of expression.matchAll(SECRET_REF)) {
      const name = m[1] ?? m[2];
      if (name === undefined) problems.push(`${file}: an expression uses the whole secrets context; only secrets.GITHUB_TOKEN is allowed`);
      else if (name !== 'GITHUB_TOKEN') problems.push(`${file}: references the secret ${name}; only GITHUB_TOKEN is allowed`);
    }
  }
  for (const at of secretsKeys(doc, '')) problems.push(`${file} ${at}: passes secrets on; only GITHUB_TOKEN is allowed`);
  const top = doc['permissions'];
  if (!isObj(top) || JSON.stringify(Object.entries(top).sort()) !== JSON.stringify(Object.entries(permissions).sort())) {
    problems.push(`${file}: permissions must be exactly ${JSON.stringify(permissions)}, not ${JSON.stringify(top ?? null)}`);
  }
  const jobs = isObj(doc['jobs']) ? doc['jobs'] : {};
  if (Object.keys(jobs).length === 0) problems.push(`${file}: no jobs`);
  for (const [id, job] of Object.entries(jobs)) {
    if (!isObj(job)) continue;
    if ('permissions' in job) problems.push(`${file} jobs.${id}: sets its own permissions; keep them at the top`);
    const timeout = job['timeout-minutes'];
    if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1) problems.push(`${file} jobs.${id}: no timeout-minutes`);
  }
  return problems;
}
