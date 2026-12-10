// Step 0c2: the migration-safety job exists, is a required check, cannot pass without
// running, and its orchestrator's plan covers every trading database, paper and live:
// each built from main's migrations then this change's, and from this change's alone,
// through the one migrate command, with live under its explicit flag.
import { readRepoFile } from '../helpers/repo-files.ts';
import { parseWorkflow } from './lib/workflows.ts';
import { pinnedReference } from './lib/postgres-image.ts';
import { migrationSafetyJobProblems } from './lib/migration-safety-job.ts';
import { planRuns, PlanError } from '../../scripts/db/lib/safety-plan.ts';
import { TRADING_DATABASES } from '../../packages/db/src/roles.ts';

const ci = () => parseWorkflow(readRepoFile('.github/workflows/ci.yml'));
const image = pinnedReference(readRepoFile('deploy/postgres/Dockerfile'));

test('the job is in ci.yml with its shape, and the required-checks aggregate needs it', () => {
  const doc = ci();
  expect(migrationSafetyJobProblems(doc, image)).toEqual([]);
  const aggregate = (doc['jobs'] as Record<string, { needs: string[] }>)['required-checks'];
  expect(aggregate?.needs).toContain('migration-safety');
});

test.each([
  ['the job removed', (j: Record<string, unknown>) => delete j['migration-safety'], /no migration-safety job/],
  ['an if on the job', (j: Record<string, Record<string, unknown>>) => ((j['migration-safety'] as Record<string, unknown>)['if'] = 'false'), /has if/],
  [
    'the orchestrator step removed',
    (j: Record<string, Record<string, unknown>>) => {
      const job = j['migration-safety'] as { steps: Record<string, unknown>[] };
      job.steps = job.steps.filter((s) => !String(s['run'] ?? '').includes('migration-safety.ts'));
    },
    /does not run scripts\/db\/migration-safety.ts/,
  ],
  [
    'a direct migrate step',
    (j: Record<string, Record<string, unknown>>) => (j['migration-safety'] as { steps: unknown[] }).steps.push({ run: 'node scripts/db/migrate.ts --binding paper' }),
    /migrates outside the orchestrator/,
  ],
])('a planted job with %s fails', (_label, plant, message) => {
  const doc = ci();
  plant(doc['jobs'] as never);
  expect(migrationSafetyJobProblems(doc, image)).toContainEqual(expect.stringMatching(message));
});

test('the plan covers paper and live, both builds, and live only under its flag', () => {
  const plan = planRuns();
  for (const { binding } of TRADING_DATABASES) {
    for (const build of ['upgraded', 'fresh'] as const) {
      const kinds = plan.filter((s) => 'binding' in s && s.binding === binding && 'build' in s && s.build === build).map((s) => s.kind);
      expect([binding, build, kinds.includes('migrate'), kinds.includes('history'), kinds.includes('schema-drift')]).toEqual([binding, build, true, true, true]);
    }
  }
  for (const s of plan) if (s.kind === 'migrate') expect([s.id, s.liveFlag]).toEqual([s.id, s.binding === 'live']);
  expect(plan.filter((s) => s.kind === 'unedited' || s.kind === 'client-fresh')).toHaveLength(2);
});

test('a list without paper or without live is refused', () => {
  expect(() => planRuns([{ name: 'granivan_paper', binding: 'paper' }])).toThrow(PlanError);
  expect(() => planRuns([{ name: 'granivan_live', binding: 'live' }])).toThrow(/MIGRATION_CHECK_BINDING_MISSING: no paper/);
});
