// Checks over the GitHub workflow files and composite actions.
import { parse } from 'yaml';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

export function parseWorkflow(text: string): Obj {
  const parsed: unknown = parse(text);
  return isObj(parsed) ? parsed : {};
}

function stepsOf(doc: Obj): { where: string; step: Obj }[] {
  const out: { where: string; step: Obj }[] = [];
  const jobs = isObj(doc['jobs']) ? doc['jobs'] : {};
  for (const [id, job] of Object.entries(jobs)) {
    if (!isObj(job)) continue;
    if (typeof job['uses'] === 'string') out.push({ where: `jobs.${id}`, step: { uses: job['uses'] } });
    const steps = Array.isArray(job['steps']) ? job['steps'] : [];
    steps.forEach((s, i) => isObj(s) && out.push({ where: `jobs.${id}.steps[${i}]`, step: s }));
  }
  const runs = isObj(doc['runs']) ? doc['runs'] : {};
  const composite = Array.isArray(runs['steps']) ? runs['steps'] : [];
  composite.forEach((s, i) => isObj(s) && out.push({ where: `runs.steps[${i}]`, step: s }));
  return out;
}

/** G33: a third-party action is pinned by its full 40-character commit SHA. */
export function actionPinProblems(file: string, doc: Obj): string[] {
  const problems: string[] = [];
  for (const { where, step } of stepsOf(doc)) {
    const uses = step['uses'];
    if (typeof uses !== 'string') continue;
    if (uses.startsWith('./')) continue; // an action in this repository
    if (/^docker:\/\/.+@sha256:[0-9a-f]{64}$/.test(uses)) continue;
    if (!/^[^@\s]+@[0-9a-f]{40}$/.test(uses)) {
      problems.push(`${file} ${where}: "${uses}" is not pinned by a full commit SHA`);
    }
  }
  return problems;
}

export function triggersOf(doc: Obj): string[] {
  const on = doc['on'];
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.map(String);
  return isObj(on) ? Object.keys(on) : [];
}

const VENDOR_SECRET = /ALPACA|IBKR|IB_|THETA|ANTHROPIC|CLAUDE|JEV/i;
const SECRET_REF = /secrets\s*(?:\.\s*([A-Za-z0-9_-]+)|\[\s*['"]([^'"]+)['"]\s*\])/g;

/** G49: a workflow a pull request can trigger references no vendor secret. */
export function vendorSecretProblems(file: string, text: string, doc: Obj): string[] {
  const triggers = triggersOf(doc);
  if (!triggers.includes('pull_request') && !triggers.includes('pull_request_target')) return [];
  const problems: string[] = [];
  for (const match of text.matchAll(SECRET_REF)) {
    const name = match[1] ?? match[2] ?? '';
    if (VENDOR_SECRET.test(name)) {
      problems.push(`${file}: a pull_request workflow references the vendor secret ${name}`);
    }
  }
  return problems;
}

function runsOf(doc: Obj): { where: string; run: string; step: Obj; job: Obj }[] {
  const out: { where: string; run: string; step: Obj; job: Obj }[] = [];
  const jobs = isObj(doc['jobs']) ? doc['jobs'] : {};
  for (const [id, job] of Object.entries(jobs)) {
    if (!isObj(job)) continue;
    const steps = Array.isArray(job['steps']) ? job['steps'] : [];
    steps.forEach((s, i) => {
      if (isObj(s) && typeof s['run'] === 'string') out.push({ where: `jobs.${id}.steps[${i}]`, run: s['run'], step: s, job });
    });
  }
  return out;
}

const AUDIT_LEVELS = ['low', 'moderate'];

/** The supply-chain gates stay at moderate and above, and block. */
export function securityGateProblems(file: string, doc: Obj): string[] {
  const problems: string[] = [];
  const runs = runsOf(doc);
  const npm = runs.filter((r) => /\bnpm audit\b/.test(r.run));
  const pip = runs.filter((r) => /\bpip-audit\b/.test(r.run));
  if (npm.length === 0) problems.push(`${file}: no step runs npm audit`);
  if (pip.length === 0) problems.push(`${file}: no step runs pip-audit`);
  for (const r of npm) {
    const level = /--audit-level[= ](\w+)/.exec(r.run)?.[1];
    if (level === undefined || !AUDIT_LEVELS.includes(level)) {
      problems.push(`${file} ${r.where}: npm audit must use --audit-level=moderate (found ${level ?? 'none'})`);
    }
  }
  for (const r of pip) {
    if (/--ignore-vuln/.test(r.run)) problems.push(`${file} ${r.where}: pip-audit ignores a vulnerability`);
  }
  for (const r of [...npm, ...pip]) {
    if (r.step['continue-on-error'] !== undefined || r.job['continue-on-error'] !== undefined) {
      problems.push(`${file} ${r.where}: a supply-chain gate has continue-on-error`);
    }
    if (/\|\|\s*(true|:|exit 0)/.test(r.run)) problems.push(`${file} ${r.where}: a supply-chain gate swallows its exit code`);
  }
  return problems;
}

/**
 * The required checks exist by name, the aggregate job needs every one of them,
 * and the aggregate treats a check that did not succeed (failed, cancelled or
 * never ran) as failed.
 */
export function requiredCheckProblems(file: string, doc: Obj, required: readonly string[], aggregate: string): string[] {
  const problems: string[] = [];
  const triggers = triggersOf(doc);
  if (!triggers.includes('pull_request')) problems.push(`${file}: not triggered on pull_request`);
  const push = isObj(doc['on']) ? doc['on']['push'] : undefined;
  const branches = isObj(push) && Array.isArray(push['branches']) ? push['branches'] : [];
  if (!branches.includes('main')) problems.push(`${file}: not triggered on push to main`);
  const jobs = isObj(doc['jobs']) ? doc['jobs'] : {};
  const byName = new Map<string, Obj>();
  for (const [id, job] of Object.entries(jobs)) {
    if (isObj(job)) byName.set(typeof job['name'] === 'string' ? job['name'] : id, { ...job, id });
  }
  for (const name of [...required, aggregate]) {
    if (!byName.has(name)) problems.push(`${file}: the required check "${name}" is not a job`);
  }
  const agg = byName.get(aggregate);
  if (agg !== undefined) {
    const ids = new Set(required.map((n) => String(byName.get(n)?.['id'] ?? n)));
    const needs = Array.isArray(agg['needs']) ? agg['needs'].map(String) : [];
    for (const id of ids) if (!needs.includes(id)) problems.push(`${file}: ${aggregate} does not need ${id}`);
    if (!/always\(\)/.test(String(agg['if'] ?? ''))) {
      problems.push(`${file}: ${aggregate} must run if: always(), or a failed need skips it`);
    }
    const text = JSON.stringify(agg['steps'] ?? []);
    if (!/needs/.test(text) || !/success/.test(text)) {
      problems.push(`${file}: ${aggregate} must fail unless every need's result is success`);
    }
  }
  return problems;
}
