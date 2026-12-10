// T-LED-1 (Step 0e, spec 2.7.3; OD-86; hardening H6): readyz reads the calling process's
// own ledger_status row. Two real sealers on the system chain, an executor's and a
// worker's; the executor's sealer is stopped, so its own row goes stale while the
// worker's stays fresh: the executor's ledger check reports LEDGER_UNWRITABLE
// (SEALER_STALE). A new sealer for the same process makes it pass again. Nothing writes
// the table but the sealers (the spec's draft tampered the row; stopping the sealer is
// the same state reached the way production reaches it).
import { createLedgerWritableReader } from '@granivan/ledger';
import { dbClientAs, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import { processName, sealerRig, until } from '../../../ledger/tests/lib/ledger-db.ts';
import { ledgerReadyCheck } from '../../src/ledger-ready.ts';

jest.setTimeout(60_000);

const LIMIT_MS = 1500;

test("another process's fresh row does not make a stale own row pass", async () => {
  const database = testDatabase('paper');
  const executorDb = dbClientAs('executor', 'paper', database, { poolSize: 1 });
  const workerDb = dbClientAs('worker', 'paper', database, { poolSize: 1 });
  const readDb = dbClientAs('executor', 'paper', database, { poolSize: 1 });
  const workerReadDb = dbClientAs('worker', 'paper', database, { poolSize: 1 });
  const own = processName();
  const signal = new AbortController().signal;
  let executor = await sealerRig({ db: executorDb, database, processName: own, passIntervalMs: 100 });
  const worker = await sealerRig({ db: workerDb, database, passIntervalMs: 100 });
  try {
    const check = ledgerReadyCheck(createLedgerWritableReader({ db: readDb, processName: own, sealerSeenLimitMs: LIMIT_MS, oldestUnsealedLimitMs: 60_000 }), { exit: () => null });
    const other = createLedgerWritableReader({ db: workerReadDb, processName: worker.processName, sealerSeenLimitMs: LIMIT_MS, oldestUnsealedLimitMs: 60_000 });
    expect(await check.run(signal)).toEqual({ status: 'ok' });

    await executor.close();
    await until(async () => (await check.run(signal)).status === 'error', LIMIT_MS + 4000, 'the own row stale');
    expect(await check.run(signal)).toEqual({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'SEALER_STALE' });
    expect(await other.read('system' as never)).toEqual({ verdict: 'WRITABLE', reason: 'OK' });

    executor = await sealerRig({ db: executorDb, database, processName: own, passIntervalMs: 100, root: executor.root });
    await until(async () => (await check.run(signal)).status === 'ok', 5000, 'the own row fresh again');
  } finally {
    await executor.close();
    await worker.close();
    for (const d of [executorDb, workerDb, readDb, workerReadDb]) await d.close();
  }
});
