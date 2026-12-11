// Step 0H-evidence: times both ledger verifiers on a seeded chain. On a fresh harness (the
// same template and clone as Jest's global setup, scripts/drills/phase-0/lib/drill.ts), it
// seals --records synthetic records into the system chain of the paper clone as worker
// (scripts/ledger/seed-synthetic.ts), then runs `granivan-ledger verify` and `python -m
// granivan_core.ledger verify` --runs times each, alternating, each as its own process with
// worker's password file, and requires every run to exit 0 with result OK over every record.
// It prints one JSON line and, with --summary <file>, appends a markdown table: the median
// and the worst of each verifier, the runner, the Postgres version and the commit. It exits
// non-zero when a run fails or when the TypeScript median is not under --budget-ms (60 s,
// the criterion of Step 0H-evidence). A run's time includes starting its process (node, or
// uv and Python), as an operator's run would.
//
// Usage: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./tests/setup/network-guard.setup.ts \
//   scripts/ledger/measure-verify.ts [--records 100000] [--runs 5] [--seed 20261211] [--summary <file>]
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import net from 'node:net';
import { availableParallelism } from 'node:os';
import { systemClock } from '../../packages/core/src/clock.ts';
import { pythonChildArgv, pythonChildEnv } from '../../tests/helpers/python-child.ts';
import { dbClientAs, rolePasswordFile, runRecord, testDatabase } from '../../tests/helpers/db/harness.ts';
import { REPO_ROOT } from '../../tests/helpers/repo-files.ts';
import dbGlobalSetup from '../../tests/setup/db-global-setup.ts';
import dbGlobalTeardown from '../../tests/setup/db-global-teardown.ts';
import { TEST_EXEC_ARGV, VERIFY_CLI, withConn } from '../../packages/ledger/tests/lib/ledger-db.ts';
import { BUDGET_MS, summaryMarkdown, timing } from './measure-verify-lib.ts';
import { seedSynthetic, type SeedReport } from './seed-synthetic.ts';

interface Run {
  readonly ms: number;
  readonly exit: number | null;
  readonly lines: readonly Record<string, unknown>[];
}

function arg(flag: string, fallback: number): number {
  const i = process.argv.indexOf(flag);
  if (i < 0) return fallback;
  const n = Number(process.argv[i + 1]);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${flag} takes a positive integer`);
  return n;
}

const parseLines = (stdout: string): Record<string, unknown>[] =>
  stdout
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);

function timed(cmd: string, args: readonly string[], env: Record<string, string>): Run {
  const from = systemClock.monotonicNs();
  const r = spawnSync(cmd, args, { encoding: 'utf8', cwd: REPO_ROOT, env, maxBuffer: 16 * 1024 * 1024, timeout: 900_000 });
  const ms = Number((systemClock.monotonicNs() - from) / 1_000_000n);
  return { ms, exit: r.status, lines: r.status === null ? [] : parseLines(r.stdout) };
}

function verifyArgs(database: string): string[] {
  const run = runRecord();
  return ['verify', '--database', database, '--chain', 'system', '--host', run.host, '--port', String(run.port), '--role', 'worker', '--password-file', rolePasswordFile('worker', 'paper')];
}

const runTs = (database: string): Run =>
  timed(process.execPath, [...TEST_EXEC_ARGV, VERIFY_CLI, ...verifyArgs(database)], { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' });

function runPy(database: string): Run {
  const argv = pythonChildArgv({ module: 'granivan_core.ledger', args: verifyArgs(database) });
  return timed(argv[0] as string, argv.slice(1), pythonChildEnv(process.env));
}

function commit(): string {
  const sha = process.env['GITHUB_SHA'];
  if (sha !== undefined && sha !== '') return sha;
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
}

function runner(): Record<string, string> {
  const pick = (k: string) => process.env[k] ?? 'unknown';
  // availableParallelism: the CPUs this process may use (the runner's vCPUs).
  return { os: pick('RUNNER_OS'), arch: pick('RUNNER_ARCH'), environment: pick('RUNNER_ENVIRONMENT'), image: `${pick('ImageOS')} ${pick('ImageVersion')}`, cpus: String(availableParallelism()) };
}

async function main(): Promise<number> {
  const records = arg('--records', 100_000);
  const runs = arg('--runs', 5);
  const seed = arg('--seed', 20_261_211);
  const budgetMs = arg('--budget-ms', BUDGET_MS);
  const si = process.argv.indexOf('--summary');
  const summary = si >= 0 ? (process.argv[si + 1] ?? null) : null;
  // G49: refuse to run without the network guard.
  if (net.Socket.prototype.connect.name !== 'guardedConnect') throw new Error('the G49 network guard is not installed: run with --import ./tests/setup/network-guard.setup.ts');
  await dbGlobalSetup({ maxWorkers: 1 });
  try {
    const database = testDatabase('paper');
    const worker = dbClientAs('worker', 'paper', database, { poolSize: 1 });
    let seeded: SeedReport;
    try {
      seeded = await seedSynthetic(worker, { count: records, seed });
    } finally {
      await worker.close();
    }
    const postgres = await withConn('worker', 'paper', async (c) => (await c.query<{ v: string }>('SELECT version() AS v'))[0]?.v ?? 'unknown', database);
    const tsRuns: Run[] = [];
    const pyRuns: Run[] = [];
    for (let i = 0; i < runs; i++) {
      tsRuns.push(runTs(database.name));
      pyRuns.push(runPy(database.name));
    }
    const ok = (r: Run) => r.exit === 0 && r.lines.length === 1 && r.lines[0]?.['result'] === 'OK' && r.lines[0]['records'] === String(records);
    const failures = [...tsRuns.map((r, i) => ({ r, name: `ts run ${String(i + 1)}` })), ...pyRuns.map((r, i) => ({ r, name: `py run ${String(i + 1)}` }))].filter((x) => !ok(x.r));
    const ts = timing(tsRuns.map((r) => r.ms));
    const py = timing(pyRuns.map((r) => r.ms));
    const report = { seed: seeded, ts, py, postgres, commit: commit(), runner: runner(), budgetMs };
    process.stdout.write(`${JSON.stringify({ ...report, failures: failures.map((f) => ({ run: f.name, exit: f.r.exit, lines: f.r.lines })), met: failures.length === 0 && ts.medianMs < budgetMs })}\n`);
    if (summary !== null) appendFileSync(summary, summaryMarkdown(report));
    return failures.length === 0 && ts.medianMs < budgetMs ? 0 : 1;
  } finally {
    await dbGlobalTeardown();
  }
}

process.exitCode = await main();
