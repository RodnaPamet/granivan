// Checks that each check main requires by name (OA-30) runs on every pull request and
// cannot pass without running. A required check that never runs blocks the merge; one
// that is skipped by an `if:`, or that sits in a matrix, passes or vanishes without
// testing anything.
import { triggersOf } from './workflows.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);

export interface Workflow {
  /** The file name under .github/workflows/, e.g. ci.yml. */
  file: string;
  doc: Obj;
}

/** The pull_request activity types GitHub runs on by default; a required check needs all three. */
const DEFAULT_PR_TYPES = ['opened', 'synchronize', 'reopened'];

/** Why a workflow does not run on every pull request into main, as problems. */
function pullRequestTriggerProblems(file: string, doc: Obj): string[] {
  if (!triggersOf(doc).includes('pull_request')) return [`${file}: not triggered on pull_request`];
  const pr = isObj(doc['on']) ? doc['on']['pull_request'] : undefined;
  if (!isObj(pr)) return [];
  const problems: string[] = [];
  for (const filter of ['paths', 'paths-ignore', 'branches-ignore']) {
    if (pr[filter] !== undefined) problems.push(`${file}: pull_request has a ${filter} filter, so a required check would not run on every pull request`);
  }
  if (pr['branches'] !== undefined && !(Array.isArray(pr['branches']) && pr['branches'].includes('main'))) {
    problems.push(`${file}: pull_request is filtered to branches that do not include main`);
  }
  if (pr['types'] !== undefined) {
    const types = Array.isArray(pr['types']) ? pr['types'].map(String) : [String(pr['types'])];
    for (const t of DEFAULT_PR_TYPES) if (!types.includes(t)) problems.push(`${file}: pull_request types leave out ${t}`);
  }
  return problems;
}

function jobsByName(doc: Obj): Map<string, Obj & { id: string }> {
  const jobs = isObj(doc['jobs']) ? doc['jobs'] : {};
  const byName = new Map<string, Obj & { id: string }>();
  for (const [id, job] of Object.entries(jobs)) {
    if (isObj(job)) byName.set(typeof job['name'] === 'string' ? job['name'] : id, { ...job, id });
  }
  return byName;
}

/**
 * Each required check is a job of exactly one workflow that runs on pull_request, the
 * workflow `homeOf` names. That workflow runs on every pull request into main. The job
 * has no `if:` (a job skipped by its condition reports success to branch protection),
 * except that `aggregate` must have `if: always()`; no matrix (its check names carry the
 * matrix values); and no continue-on-error on the job or a step.
 */
export function requiredCheckWorkflowProblems(
  workflows: readonly Workflow[],
  required: readonly string[],
  homeOf: (name: string) => string,
  aggregate?: string,
): string[] {
  const problems: string[] = [];
  const onPr = workflows.filter((w) => triggersOf(w.doc).includes('pull_request'));
  const checked = new Set<string>();
  for (const name of required) {
    const homes = onPr.filter((w) => jobsByName(w.doc).has(name)).sort((a, b) => a.file.localeCompare(b.file));
    if (homes.length === 0) {
      problems.push(`the required check "${name}" is not a job of any workflow that runs on pull_request`);
      continue;
    }
    if (homes.length > 1) {
      problems.push(`the required check "${name}" is a job of ${homes.map((w) => w.file).join(' and ')}; a job of either would satisfy it`);
      continue;
    }
    const home = homes[0] as Workflow;
    if (home.file !== homeOf(name)) problems.push(`the required check "${name}" runs in ${home.file}, not in ${homeOf(name)}`);
    if (!checked.has(home.file)) {
      checked.add(home.file);
      problems.push(...pullRequestTriggerProblems(home.file, home.doc));
    }
    const job = jobsByName(home.doc).get(name) as Obj & { id: string };
    const where = `${home.file} jobs.${job.id}`;
    if (name === aggregate) {
      if (!/always\(\)/.test(String(job['if'] ?? ''))) problems.push(`${where}: the aggregate must run if: always()`);
    } else if (job['if'] !== undefined) {
      problems.push(`${where}: a required job has an if: condition, and a skipped job passes branch protection`);
    }
    if (isObj(job['strategy']) && job['strategy']['matrix'] !== undefined) {
      problems.push(`${where}: a required job has a matrix, so no check carries the name "${name}"`);
    }
    if (job['continue-on-error'] !== undefined) problems.push(`${where}: a required job has continue-on-error`);
    const steps = Array.isArray(job['steps']) ? job['steps'] : [];
    steps.forEach((step, i) => {
      if (isObj(step) && step['continue-on-error'] !== undefined) problems.push(`${where}.steps[${i}]: a step of a required job has continue-on-error`);
    });
  }
  return problems;
}
