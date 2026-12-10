// The shape of the migration-safety job (Step 0c2). Ported from the idea of
// inflect-compliance tests/guardrails/schema-drift-gate-runs-in-ci.test.ts: the gate
// must exist in CI and must not be able to pass without checking. A check that reads the
// wrong database, or only one binding, is this step's named risk.
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const runOf = (s: Obj): string => (typeof s['run'] === 'string' ? s['run'] : '');

export function migrationSafetyJobProblems(ci: Obj, postgresImage: string | null): string[] {
  const jobs = isObj(ci['jobs']) ? ci['jobs'] : {};
  const job = jobs['migration-safety'];
  if (!isObj(job)) return ['ci.yml: no migration-safety job'];
  const out: string[] = [];
  if (job['name'] !== 'migration-safety') out.push('migration-safety: its name is not migration-safety');
  for (const key of ['if', 'continue-on-error', 'strategy']) if (job[key] !== undefined) out.push(`migration-safety: has ${key}, so it could pass without checking`);
  const services = isObj(job['services']) ? job['services'] : {};
  const pg = isObj(services['postgres']) ? services['postgres'] : undefined;
  if (pg === undefined || pg['image'] !== postgresImage) out.push('migration-safety: no postgres service on the pinned image');
  const steps = Array.isArray(job['steps']) ? job['steps'].filter(isObj) : [];
  for (const s of steps) {
    if (s['continue-on-error'] !== undefined || s['if'] !== undefined) out.push(`migration-safety: step "${String(s['name'] ?? s['run'])}" can be skipped or ignored`);
  }
  const at = (re: RegExp): number => steps.findIndex((s) => re.test(runOf(s)));
  const mark = at(/scripts\/db\/mark-throwaway-cluster\.ts/);
  const boot = at(/scripts\/db\/bootstrap-roles\.ts --binding both/);
  const base = at(/scripts\/db\/resolve-base\.ts/);
  const run = at(/scripts\/db\/migration-safety\.ts --base "\$BASE"/);
  if (mark < 0) out.push('migration-safety: does not mark the cluster throwaway');
  if (boot < 0) out.push('migration-safety: does not bootstrap both bindings');
  if (mark >= 0 && boot >= 0 && mark > boot) out.push('migration-safety: marks the cluster after the bootstrap, which the marker refuses');
  if (base < 0) out.push('migration-safety: does not resolve its base');
  if (run < 0) out.push('migration-safety: does not run scripts/db/migration-safety.ts with the resolved base');
  if (run >= 0 && (run < base || run < boot)) out.push('migration-safety: runs before its base or its bootstrap');
  if (steps.some((s) => /prisma\s+migrate\s+(deploy|dev|reset|resolve)|scripts\/db\/migrate\.ts/.test(runOf(s)))) {
    out.push('migration-safety: migrates outside the orchestrator, which would hide the base build');
  }
  const checkout = runOf(steps[0] ?? {});
  if (!/--depth=2/.test(checkout) || !/BEFORE/.test(checkout)) out.push('migration-safety: the checkout does not fetch the base (a parent, or the push\'s before)');
  return out;
}
