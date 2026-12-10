// The plan of a migration-safety run (Step 0c2), pure. For each trading database
// (TRADING_DATABASES, never a flag): an upgraded build (the base commit's migrations,
// then the head's, through the migrate command) and a fresh build (the head's alone, on
// a scratch database), each checked for its history and against the Prisma schema; plus
// the merged-migration comparison and the client freshness, once.
import { TRADING_DATABASES, type Binding } from '../../../packages/db/src/roles.ts';

export type Tree = 'base' | 'head';
export type Build = 'upgraded' | 'fresh';

export type Step =
  | { readonly kind: 'unedited'; readonly id: string }
  | { readonly kind: 'base-tree'; readonly id: string }
  | { readonly kind: 'create-fresh'; readonly id: string; readonly binding: Binding }
  | { readonly kind: 'migrate'; readonly id: string; readonly build: Build; readonly tree: Tree; readonly binding: Binding; readonly liveFlag: boolean }
  | { readonly kind: 'history'; readonly id: string; readonly build: Build; readonly tree: Tree; readonly binding: Binding }
  | { readonly kind: 'schema-drift'; readonly id: string; readonly build: Build; readonly binding: Binding }
  | { readonly kind: 'drop-fresh'; readonly id: string; readonly binding: Binding }
  | { readonly kind: 'client-fresh'; readonly id: string };

export class PlanError extends Error {
  readonly code = 'MIGRATION_CHECK_BINDING_MISSING';
}

export function planRuns(databases: readonly { readonly name: string; readonly binding: Binding }[] = TRADING_DATABASES): Step[] {
  for (const b of ['paper', 'live'] as const) {
    if (!databases.some((d) => d.binding === b)) throw new PlanError(`MIGRATION_CHECK_BINDING_MISSING: no ${b} database in the list`);
  }
  const steps: Step[] = [{ kind: 'unedited', id: 'unedited' }, { kind: 'base-tree', id: 'base-tree' }];
  for (const { binding } of databases) {
    const live = binding === 'live';
    steps.push(
      { kind: 'migrate', id: `upgraded ${binding}: migrate base`, build: 'upgraded', tree: 'base', binding, liveFlag: live },
      // The base build read the base's files: its history equals them exactly.
      { kind: 'history', id: `upgraded ${binding}: base history`, build: 'upgraded', tree: 'base', binding },
      { kind: 'migrate', id: `upgraded ${binding}: migrate head`, build: 'upgraded', tree: 'head', binding, liveFlag: live },
      { kind: 'history', id: `upgraded ${binding}: history`, build: 'upgraded', tree: 'head', binding },
      { kind: 'schema-drift', id: `upgraded ${binding}: schema drift`, build: 'upgraded', binding },
    );
  }
  for (const { binding } of databases) {
    steps.push(
      { kind: 'create-fresh', id: `fresh ${binding}: create`, binding },
      { kind: 'migrate', id: `fresh ${binding}: migrate head`, build: 'fresh', tree: 'head', binding, liveFlag: binding === 'live' },
      { kind: 'history', id: `fresh ${binding}: history`, build: 'fresh', tree: 'head', binding },
      { kind: 'schema-drift', id: `fresh ${binding}: schema drift`, build: 'fresh', binding },
      { kind: 'drop-fresh', id: `fresh ${binding}: drop`, binding },
    );
  }
  steps.push({ kind: 'client-fresh', id: 'client fresh' });
  return steps;
}

export interface StepResult {
  readonly exit: number;
  readonly output: string;
}

export type Verdict = 'pass' | 'fail' | 'not run';
export interface ReportRow {
  readonly id: string;
  readonly verdict: Verdict;
  readonly output: string;
}

/**
 * Whether `step` cannot run once `other` (an earlier step) failed. An upgraded step needs
 * the base tree, every migrate of its build and binding, and the base build's history
 * (which proves the build started from the base's files). A fresh step needs its
 * database and every migrate of its build and binding. Dropping the fresh database
 * always runs.
 */
export function dependsOn(step: Step, other: Step): boolean {
  if (step.kind !== 'migrate' && step.kind !== 'history' && step.kind !== 'schema-drift') return false;
  const same = 'binding' in other && other.binding === step.binding;
  if (step.build === 'upgraded') {
    if (other.kind === 'base-tree') return true;
    if (other.kind === 'migrate' && other.build === 'upgraded' && same) return true;
    return other.kind === 'history' && other.build === 'upgraded' && other.tree === 'base' && same;
  }
  if (other.kind === 'create-fresh' && same) return true;
  return other.kind === 'migrate' && other.build === 'fresh' && same;
}

/**
 * Runs the plan in order. A failed step does not stop the independent ones, so one run
 * reports every finding; a step whose migrate (or base build) failed is `not run`, and
 * the run fails. The runner is injected (tests pass a recording one).
 */
export async function runPlan(plan: readonly Step[], run: (step: Step) => Promise<StepResult>): Promise<{ ok: boolean; rows: ReportRow[] }> {
  const rows: ReportRow[] = [];
  const failed: Step[] = [];
  for (const step of plan) {
    if (failed.some((f) => dependsOn(step, f))) {
      rows.push({ id: step.id, verdict: 'not run', output: '' });
      continue;
    }
    let result: StepResult;
    try {
      result = await run(step);
    } catch (err) {
      result = { exit: 2, output: err instanceof Error ? err.message : String(err) };
    }
    rows.push({ id: step.id, verdict: result.exit === 0 ? 'pass' : 'fail', output: result.output });
    if (result.exit !== 0) failed.push(step);
  }
  return { ok: rows.every((r) => r.verdict === 'pass'), rows };
}
