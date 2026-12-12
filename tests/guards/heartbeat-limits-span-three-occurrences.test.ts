// Spec 2.4 (Step 0f): a watched job class's heartbeat limit is at least three times the
// shortest gap between its occurrences, in every worker configuration whose binding schedules
// it. A tighter limit pages on one slow or skipped run; the readiness check is for a worker that
// has stopped working, not for one late run. The population is every deploy/config/worker-*.yaml
// and the dev stack's deploy/config/dev/worker-*.yaml (Step 1a2) tracked by git; the cadence comes from pg-boss's own cron evaluation in New York time.
import { parseStrictYaml, type YamlMap } from '../../packages/runtime/src/config/strict-yaml.ts';
import { JOB_HANDLER_REGISTRY } from '../../apps/worker/src/queue/job-classes.ts';
import { createQueueClient } from '../../apps/worker/src/queue/pgboss-adapter.ts';
import { SCHEDULES, type ScheduleRow } from '../../apps/worker/src/queue/schedules.ts';
import { cadenceSeconds } from '../../apps/worker/src/queue/staleness.ts';
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';

const client = createQueueClient(
  { host: '127.0.0.1', port: 1, database: 'none', user: 'none', password: () => 'none', poolSize: 1, applicationName: 'preview', connectTimeoutMs: 100 },
  { error: () => undefined },
);
// pg-boss gives up on a preview after one second of wall time, which 1000 occurrences in one
// call can exceed on a loaded runner: page 1000 occurrences in calls of 100.
function cadenceOf(cron: string): number {
  const all: Date[] = [];
  let from = new Date('2026-01-01T00:00:00Z');
  while (all.length < 1000) {
    const chunk = client.previewSchedule(cron, from, 100);
    if (chunk.length === 0) break;
    all.push(...chunk);
    from = new Date((chunk[chunk.length - 1] as Date).getTime() + 1000);
  }
  return cadenceSeconds(all);
}

function problems(file: string, config: YamlMap, rows: readonly ScheduleRow[]): string[] {
  const binding = config['binding'];
  const jobs = config['jobs'] as YamlMap | undefined;
  const out: string[] = [];
  for (const row of rows) {
    if (typeof binding !== 'string' || !row.bindings.includes(binding as never)) continue;
    if (JOB_HANDLER_REGISTRY[row.job]?.heartbeat !== 'watched') continue;
    const policy = jobs?.[row.job.replaceAll('-', '_')] as YamlMap | undefined;
    const limit = policy?.['heartbeat_limit_s'];
    const cadence = cadenceOf(row.cron);
    if (typeof limit !== 'number') out.push(`${file}: jobs.${row.job.replaceAll('-', '_')}.heartbeat_limit_s is missing`);
    else if (limit < 3 * cadence) out.push(`${file}: jobs.${row.job.replaceAll('-', '_')}.heartbeat_limit_s ${limit} < 3 x ${cadence}`);
  }
  return out;
}

const workerConfigs = () => repoFiles().filter((f) => /^deploy\/config\/(dev\/)?worker-[a-z]+\.yaml$/.test(f));

test('the population: a worker configuration for each binding', () => {
  expect(workerConfigs().sort()).toEqual(['deploy/config/dev/worker-paper.yaml', 'deploy/config/worker-live.yaml', 'deploy/config/worker-paper.yaml']);
});

test('every watched class scheduled for a binding has a heartbeat limit of at least three cadences there', () => {
  const found = workerConfigs().flatMap((f) => problems(f, parseStrictYaml(readRepoFile(f), f), SCHEDULES));
  expect(found).toEqual([]);
});

test('planted: a limit of two days on a daily class fails; one of three days passes', () => {
  const row: ScheduleRow = { job: 'sample-daily-seal', cron: '17 4 * * *', missed: 'skip', bindings: ['paper'], reason: 'planted' };
  const config = (limit: number): YamlMap => ({ binding: 'paper', jobs: { sample_daily_seal: { heartbeat_limit_s: limit } } });
  expect(problems('planted.yaml', config(172_800), [row])).toEqual(['planted.yaml: jobs.sample_daily_seal.heartbeat_limit_s 172800 < 3 x 82800']);
  expect(problems('planted.yaml', config(248_400), [row])).toEqual([]);
  expect(problems('planted.yaml', { binding: 'live', jobs: {} }, [row])).toEqual([]);
});
