// T-LED-3 (Step 0e, spec 2.7.5 and 3.2): runStart for worker-paper opens the spool, then
// forks the real child sealer, which writes its own system row: the ledger check reads ok
// and the child is alive after three pass intervals. Forking with no spool opened first
// makes the child refuse, so the order of start steps 11 and 13 is load-bearing.
// The checker accepts only the name granivan_paper, so this runs on the real database
// that CI bootstraps and migrates (spec section 6), as worker_paper.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { reserveConnections, rolePasswordFile, runRecord } from '../../../../tests/helpers/db/harness.ts';
import { renderYaml, secretsDir, setPath, tempDir, validConfig, type TempDir } from '../../../../tests/helpers/runtime-config.ts';
import { forkSealer } from '../../src/ledger-ready.ts';
import { dbClientOptionsOf, runStart, type RunningProcess } from '../../src/start.ts';
import { checkProcessConfig, type OrderPathConfig } from '../../src/config/check.ts';
import { lookupProcess, systemClock, type ProcessEntry } from '@granivan/core';

jest.setTimeout(60_000);

const EXEC_ARGV = ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--import', path.join(REPO_ROOT, 'tests/setup/network-guard.setup.ts')];
const PASS_MS = 200;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const dirs: TempDir[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) d.remove();
});

function workerDoc(spoolRoot: string) {
  const run = runRecord();
  let doc = validConfig('worker', 'paper');
  for (const [k, v] of [
    ['database.host', run.host],
    ['database.port', run.port],
    ['database.pool_size', 1],
    ['ledger.spool_root', spoolRoot],
    ['ledger.pass_interval_ms', PASS_MS],
    ['ledger.sealer_seen_limit_ms', 5000],
  ] as const) {
    doc = setPath(doc, k, v);
  }
  return doc;
}

test('the spool opens, the child seals its own row, and readyz reads ok', async () => {
  const spool = tempDir('granivan-spool-');
  const conf = tempDir('granivan-config-');
  const secrets = secretsDir([{ name: 'db-worker-paper', mode: '0400', content: readFileSync(rolePasswordFile('worker', 'paper'), 'latin1') }]);
  dirs.push(spool, conf, secrets);
  const file = path.join(conf.dir, 'worker-paper.yaml');
  writeFileSync(file, renderYaml(workerDoc(spool.dir)));
  const release = reserveConnections(2);
  let handle: RunningProcess | null = null;
  try {
    const lines: string[] = [];
    const outcome = await runStart({
      kind: 'worker',
      argv: ['--process', 'worker-paper', '--config', file],
      secretsRoot: secrets.dir,
      env: {},
      stdout: (l) => lines.push(l),
      stderr: (l) => lines.push(l),
      sealerExecArgv: EXEC_ARGV,
    });
    if (outcome.kind !== 'running') throw new Error(`refused: ${outcome.line}`);
    handle = outcome.handle;
    expect(lines).toEqual([`started worker-paper paper probe 127.0.0.1:${String(handle.probe.port)}`]);
    const deadline = systemClock.monotonicNs() + 15_000_000_000n;
    let report = await handle.readiness();
    while (report.status !== 'ready' && systemClock.monotonicNs() < deadline) {
      await sleep(PASS_MS);
      report = await handle.readiness();
    }
    expect(report).toEqual({
      status: 'ready',
      binding: 'paper',
      checks: [
        { name: 'database', status: 'ok' },
        { name: 'database_binding', status: 'ok' },
        { name: 'ledger', status: 'ok' },
      ],
      failed: [],
    });
    await sleep(3 * PASS_MS);
    const sealer = handle.sealer;
    expect(sealer).not.toBeNull();
    expect(() => process.kill((sealer as { pid: number }).pid, 0)).not.toThrow();
  } finally {
    await handle?.stop();
    release();
  }
});

test('forking the sealer before the spool is opened: the child refuses to start', async () => {
  const spool = tempDir('granivan-spool-');
  dirs.push(spool);
  const entry = lookupProcess('worker-paper') as ProcessEntry;
  const config = checkProcessConfig(
    { entry, file: 'w.yaml', text: renderYaml(workerDoc(spool.dir)), dev: false, secretsRoot: '/run/secrets', secrets: { names: [], stats: new Map(), contents: new Map() } },
    { skipSecrets: true },
  ) as OrderPathConfig;
  const release = reserveConnections(1);
  try {
    const dbOptions = { ...dbClientOptionsOf(config.database, 'worker_paper', rolePasswordFile('worker', 'paper'), 'paper') };
    await expect(
      forkSealer({ binding: 'paper', database: 'granivan_paper', processName: 'worker-paper', ledger: config.ledger as NonNullable<OrderPathConfig['ledger']> }, dbOptions, () => {}, EXEC_ARGV),
    ).rejects.toMatchObject({ code: 'LEDGER_CONFIG_INVALID', message: expect.stringContaining('LEDGER_SPOOL_NOT_OWNED') });
  } finally {
    release();
  }
});
