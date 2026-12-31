// Usage: node scripts/ci/ci-wall-time.ts --repo <owner/name> [--days 7] [--json]
// Reads completed pull-request runs of .github/workflows/ci.yml through `gh api`
// and prints p50 and p90 wall time (run start to last update) as markdown.
import { execFileSync } from 'node:child_process';
import { summarise, wallSeconds, type RunTiming } from './lib/wall-time.ts';
// The one clock (G3). ci-wall-time.yml runs this file with no npm install, so clock.ts
// and instant.ts import no package (packages/core/src/clock-runs-without-node-modules.test.ts).
import { systemClock } from '../../packages/core/src/clock.ts';

const args = process.argv.slice(2);
const value = (flag: string): string | undefined => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const repo = value('--repo');
const days = Number(value('--days') ?? '7');
if (repo === undefined || !Number.isInteger(days) || days < 1) {
  console.error('usage: ci-wall-time.ts --repo <owner/name> [--days 7] [--json]');
  process.exit(2);
}
const since = systemClock.now().plusMicros(-BigInt(days) * 86_400_000_000n).utcDate().toString();
const runs: RunTiming[] = [];
for (let page = 1; ; page += 1) {
  const out = execFileSync(
    'gh',
    [
      'api',
      `repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&status=completed&created=>=${since}&per_page=100&page=${page}`,
      // Keep only the three fields read below. A full page of 100 run objects outgrew
      // execFileSync's default 1 MiB buffer (spawnSync gh ENOBUFS, 2026-12-28).
      '--jq',
      '{workflow_runs: [.workflow_runs[] | {id, run_started_at, updated_at}]}',
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const batch = (JSON.parse(out) as { workflow_runs: { id: number; run_started_at: string; updated_at: string }[] }).workflow_runs;
  for (const r of batch) runs.push({ id: r.id, startedAt: r.run_started_at, updatedAt: r.updated_at });
  if (batch.length < 100) break;
}
if (args.includes('--json')) {
  console.log(JSON.stringify({ since, days, runs: runs.map((r) => ({ id: r.id, seconds: wallSeconds(r) })) }, null, 2));
} else {
  console.log(summarise(runs, days));
}
