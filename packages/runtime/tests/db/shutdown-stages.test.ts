// The staged shutdown of a running worker (Step 0f, spec 2.5), in-process on the real
// granivan_paper as worker_paper:
// - the worker's stages are the five of its configuration, in order, with their budgets;
// - taking work stops before the drain; a drain that never ends is cut at its budget (its
//   signal aborts and its cut hook runs) and the later stages still run;
// - a sealer stage past its budget kills the child; the spool directory and its unsealed lines
//   stay for the next start, and the owner lock is released.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runStages } from '@granivan/core';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { reserveConnections, rolePasswordFile, runRecord } from '../../../../tests/helpers/db/harness.ts';
import { renderYaml, secretsDir, setPath, tempDir, validConfig, type TempDir } from '../../../../tests/helpers/runtime-config.ts';
import { runStart, type ProcessExtension, type RunningProcess } from '../../src/start.ts';

jest.setTimeout(60_000);

const EXEC_ARGV = ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', path.join(REPO_ROOT, 'tests/setup/network-guard.setup.ts')];

const dirs: TempDir[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) d.remove();
});

async function startWorker(stages: Record<string, number>, ext: ProcessExtension): Promise<{ handle: RunningProcess; spool: string; release: () => void }> {
  const spool = tempDir('granivan-spool-');
  const conf = tempDir('granivan-config-');
  const secrets = secretsDir([{ name: 'db-worker-paper', mode: '0400', content: readFileSync(rolePasswordFile('worker', 'paper'), 'latin1') }]);
  dirs.push(spool, conf, secrets);
  const run = runRecord();
  let doc = validConfig('worker', 'paper');
  for (const [k, v] of [
    ['database.host', run.host],
    ['database.port', run.port],
    ['database.pool_size', 1],
    ['ledger.spool_root', spool.dir],
    ['ledger.pass_interval_ms', 200],
    ...Object.entries(stages).map(([k2, v2]) => [`shutdown.stages.${k2}`, v2] as const),
  ] as const) {
    doc = setPath(doc, k, v);
  }
  const file = path.join(conf.dir, 'worker-paper.yaml');
  writeFileSync(file, renderYaml(doc));
  const release = reserveConnections(2);
  const outcome = await runStart({
    kind: 'worker',
    argv: ['--process', 'worker-paper', '--config', file],
    secretsRoot: secrets.dir,
    env: {},
    stdout: () => undefined,
    stderr: () => undefined,
    sealerExecArgv: EXEC_ARGV,
    extend: async () => ext,
  });
  if (outcome.kind !== 'running') {
    release();
    throw new Error(`refused: ${outcome.line}`);
  }
  return { handle: outcome.handle, spool: spool.dir, release };
}

const lockFiles = (spool: string) =>
  readdirSync(path.join(spool, 'paper', 'worker-paper')).filter((f) => f.startsWith('lock.owner.'));

test('the worker stops in its five stages; a drain that never ends is cut and the later stages run', async () => {
  const events: string[] = [];
  let drainSignal: AbortSignal | null = null;
  const ext: ProcessExtension = {
    checks: [],
    stopTakingWork: async () => void events.push('stop taking work'),
    drain: (signal) => {
      events.push('drain');
      drainSignal = signal;
      return new Promise(() => undefined);
    },
    onDrainCut: () => void events.push('drain cut'),
  };
  const budgets = { stop_taking_work_ms: 2000, finish_or_release_job_ms: 1000, stop_sealer_ms: 8000, close_database_ms: 2000, flush_logs_ms: 500 };
  const { handle, spool, release } = await startWorker(budgets, ext);
  try {
    expect(handle.stages().map((s) => [s.name, s.budgetMs])).toEqual([
      ['stop_taking_work', 2000],
      ['finish_or_release_job', 1000],
      ['stop_sealer', 8000],
      ['close_database', 2000],
      ['flush_logs', 500],
    ]);
    expect(lockFiles(spool)).toHaveLength(1);
    const sealer = handle.sealer as { pid: number };
    const r = await runStages(handle.stages(), { onStage: (s) => events.push(`${s.name} ${s.outcome}`) });
    expect(events).toEqual([
      'stop taking work',
      'stop_taking_work ok',
      'drain',
      'drain cut',
      'finish_or_release_job timeout',
      'stop_sealer ok',
      'close_database ok',
      'flush_logs ok',
    ]);
    expect((drainSignal as AbortSignal | null)?.aborted).toBe(true);
    expect(r.ok).toBe(false);
    expect(() => process.kill(sealer.pid, 0)).toThrow();
    expect(lockFiles(spool)).toEqual([]);
  } finally {
    release();
  }
});

test('a sealer stage past its budget kills the child; the spool stays and the lock is released', async () => {
  const ext: ProcessExtension = { checks: [], stopTakingWork: async () => undefined, drain: async () => undefined, onDrainCut: () => undefined };
  const budgets = { stop_taking_work_ms: 2000, finish_or_release_job_ms: 1000, stop_sealer_ms: 1, close_database_ms: 2000, flush_logs_ms: 500 };
  const { handle, spool, release } = await startWorker(budgets, ext);
  try {
    const sealer = handle.sealer;
    expect(sealer).not.toBeNull();
    const r = await runStages(handle.stages());
    expect(r.results.find((s) => s.name === 'stop_sealer')?.outcome).toBe('timeout');
    const exit = await (sealer as { exited: Promise<{ signal: string | null }> }).exited;
    expect(exit.signal).toBe('SIGKILL');
    // The writer closes after the killed child exits: the lock goes, the spool directory stays.
    for (let i = 0; i < 50 && lockFiles(spool).length > 0; i++) await new Promise((res) => setTimeout(res, 20));
    expect(lockFiles(spool)).toEqual([]);
    expect(readdirSync(path.join(spool, 'paper'))).toEqual(['worker-paper']);
  } finally {
    release();
  }
});
