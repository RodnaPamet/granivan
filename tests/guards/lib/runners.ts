// MH-24: every job runs on a GitHub-hosted runner. A self-hosted runner on a repository
// anyone can open a pull request against can be taken over, with every secret it holds.
import { parseWorkflow } from './workflows.ts';

export { parseWorkflow };

/** The GitHub-hosted runner labels a job may name. Keep it short. */
export const GITHUB_HOSTED_LABELS: readonly string[] = ['ubuntu-24.04', 'ubuntu-24.04-arm'];

/** A workflow file or a composite action, as repo-relative paths. */
export const isWorkflowOrAction = (rel: string): boolean => /^\.github\/(workflows|actions)\/.+\.ya?ml$/.test(rel);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

function labelProblem(value: unknown, allowed: readonly string[]): string | undefined {
  if (typeof value !== 'string') return `${JSON.stringify(value)} is not a plain label`;
  if (value.includes('${{')) return `"${value}" is an expression, not a plain label`;
  if (value.trim().toLowerCase() === 'self-hosted') return 'names a self-hosted runner';
  if (!allowed.includes(value)) return `"${value}" is not on the allowlist of GitHub-hosted labels (${allowed.join(', ')})`;
  return undefined;
}

function runsOnProblems(value: unknown, allowed: readonly string[]): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return ['is an empty list'];
    return value.flatMap((v) => labelProblem(v, allowed) ?? []);
  }
  if (isObj(value)) return ['is a runner group or a labels object, not a GitHub-hosted label'];
  const p = labelProblem(value, allowed);
  return p === undefined ? [] : [p];
}

/** Every `runs-on` in the document, wherever it sits, with its path. */
export function runsOnValues(doc: unknown): { where: string; value: unknown }[] {
  const out: { where: string; value: unknown }[] = [];
  const walk = (node: unknown, where: string): void => {
    if (Array.isArray(node)) node.forEach((v, i) => walk(v, `${where}[${i}]`));
    else if (isObj(node)) {
      for (const [key, v] of Object.entries(node)) {
        const at = where === '' ? key : `${where}.${key}`;
        if (key === 'runs-on') out.push({ where: at, value: v });
        else walk(v, at);
      }
    }
  };
  walk(doc, '');
  return out;
}

/**
 * A reusable workflow a job may call: a file of this repository, which this same scan
 * checks. One in another repository (`owner/repo/.github/workflows/x.yml@ref`) chooses
 * its own runners where this scan cannot see them.
 */
const LOCAL_REUSABLE_WORKFLOW = /^\.\/\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/;

/**
 * One message per `runs-on` that is not exactly a label on the allowlist (a list must
 * hold only such labels), per job that has no `runs-on` and calls no reusable
 * workflow, and per job that calls a reusable workflow outside this repository.
 */
export function runnerProblems(file: string, doc: Obj, allowed: readonly string[] = GITHUB_HOSTED_LABELS): string[] {
  const problems: string[] = [];
  for (const { where, value } of runsOnValues(doc)) {
    for (const p of runsOnProblems(value, allowed)) problems.push(`${file} ${where}: runs-on ${p}`);
  }
  const jobs = isObj(doc['jobs']) ? doc['jobs'] : {};
  for (const [id, job] of Object.entries(jobs)) {
    if (!isObj(job)) continue;
    const uses = job['uses'];
    if (uses !== undefined && (typeof uses !== 'string' || !LOCAL_REUSABLE_WORKFLOW.test(uses) || uses.includes('..'))) {
      problems.push(`${file} jobs.${id}: calls ${JSON.stringify(uses)}, not a reusable workflow of this repository (./.github/workflows/<name>.yml), so its runner is not checked`);
    } else if (!('runs-on' in job) && uses === undefined) {
      problems.push(`${file} jobs.${id}: has no runs-on`);
    }
  }
  return problems;
}
