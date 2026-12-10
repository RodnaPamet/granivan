// T-LED-2 (Step 0e, spec 2.7.3; OD-86): the ledger readiness check reads the caller's own
// ledger_status row on the system chain. No own row, a row owned by another role, a failed
// read and an exited sealer child each report LEDGER_UNWRITABLE with the reader's reason.
// Rows are written only by real sealers (0d's test rig), never directly.
import { createServer } from 'node:net';
import { createDbClient } from '@granivan/db';
import { createLedgerWritableReader, type SealerChildExit } from '@granivan/ledger';
import { dbClientAs, dbClientOptionsAs, reserveConnections, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import { processName, sealerRig } from '../../../ledger/tests/lib/ledger-db.ts';
import { ledgerReadyCheck, watchSealer, type SealerExitWatch } from '../../src/ledger-ready.ts';

jest.setTimeout(30_000);

const running: SealerExitWatch = { exit: () => null };
const signal = new AbortController().signal;

test('its own fresh row is ok; no own row is NO_ROW; a row of another role is NOT_OWNER', async () => {
  const db = dbClientAs('executor', 'paper', undefined, { poolSize: 1 });
  const ownDb = dbClientAs('executor', 'paper', undefined, { poolSize: 1 });
  const otherDb = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  const own = processName();
  const reader = createLedgerWritableReader({ db, processName: own, sealerSeenLimitMs: 60_000, oldestUnsealedLimitMs: 60_000 });
  try {
    expect(await ledgerReadyCheck(reader, running).run(signal)).toEqual({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'NO_ROW' });
    const ownRig = await sealerRig({ db: ownDb, database: testDatabase('paper'), processName: own });
    const otherRig = await sealerRig({ db: otherDb, database: testDatabase('paper') });
    try {
      expect(await ledgerReadyCheck(reader, running).run(signal)).toEqual({ status: 'ok' });
      const wrong = createLedgerWritableReader({ db, processName: otherRig.processName, sealerSeenLimitMs: 60_000, oldestUnsealedLimitMs: 60_000 });
      expect(await ledgerReadyCheck(wrong, running).run(signal)).toEqual({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'NOT_OWNER' });
    } finally {
      await ownRig.close();
      await otherRig.close();
    }
  } finally {
    await db.close();
    await ownDb.close();
    await otherDb.close();
  }
});

test('a read that fails is READ_FAILED (a client whose port no longer answers)', async () => {
  const srv = createServer();
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  await new Promise<void>((r) => srv.close(() => r()));
  const release = reserveConnections(1);
  const db = createDbClient({ ...dbClientOptionsAs('executor', 'paper'), port, poolSize: 1, connectTimeoutMs: 500 });
  try {
    const reader = createLedgerWritableReader({ db, processName: processName(), sealerSeenLimitMs: 60_000, oldestUnsealedLimitMs: 60_000 });
    expect(await ledgerReadyCheck(reader, running).run(signal)).toEqual({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'READ_FAILED' });
  } finally {
    await db.close();
    release();
  }
});

test('an exited sealer child is SEALER_EXITED, before the row is read', async () => {
  let resolve: (e: SealerChildExit) => void = () => {};
  const exited = new Promise<SealerChildExit>((r) => (resolve = r));
  const watch = watchSealer({ exited });
  let reads = 0;
  const reader = { read: async () => (reads++, { verdict: 'WRITABLE' as const, reason: 'OK' as const }) };
  expect(await ledgerReadyCheck(reader, watch).run(signal)).toEqual({ status: 'ok' });
  resolve({ code: 1, signal: null, haltCode: 'LEDGER_SPOOL_NOT_OWNED' });
  await exited;
  expect(await ledgerReadyCheck(reader, watch).run(signal)).toEqual({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'SEALER_EXITED' });
  expect(reads).toBe(1);
});
