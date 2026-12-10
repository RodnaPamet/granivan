// T-LED-2 (Step 0e, spec 2.7.3; OD-86): the ledger readiness check reads the caller's own
// ledger_status row on the system chain. No own row, a row owned by another role, a failed
// read and an exited sealer child each report LEDGER_UNWRITABLE with the reader's reason.
import { randomBytes } from 'node:crypto';
import { createLedgerWritableReader, type SealerChildExit } from '@granivan/ledger';
import { createServer } from 'node:net';
import { createDbClient } from '@granivan/db';
import { connectAs, dbClientAs, dbClientOptionsAs, reserveConnections } from '../../../../tests/helpers/db/harness.ts';
import { ledgerReadyCheck, watchSealer, type SealerExitWatch } from '../../src/ledger-ready.ts';

jest.setTimeout(30_000);

const processName = () => `t-${randomBytes(4).toString('hex')}`;
const running: SealerExitWatch = { exit: () => null };
const signal = new AbortController().signal;

async function seen(base: 'worker' | 'executor', name: string): Promise<void> {
  const c = await connectAs(base, 'paper');
  try {
    await c.query(`SELECT public.ledger_status_write('system', $1, 'SEEN', NULL::bigint, NULL, NULL)`, [name]);
  } finally {
    await c.close();
  }
}

test('its own fresh row is ok; no own row is NO_ROW; a row of another role is NOT_OWNER', async () => {
  const db = dbClientAs('executor', 'paper', undefined, { poolSize: 1 });
  try {
    const own = processName();
    const reader = createLedgerWritableReader({ db, processName: own, sealerSeenLimitMs: 60_000, oldestUnsealedLimitMs: 60_000 });
    expect(await ledgerReadyCheck(reader, running).run(signal)).toEqual({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'NO_ROW' });
    await seen('executor', own);
    expect(await ledgerReadyCheck(reader, running).run(signal)).toEqual({ status: 'ok' });

    const others = processName();
    await seen('worker', others);
    const wrong = createLedgerWritableReader({ db, processName: others, sealerSeenLimitMs: 60_000, oldestUnsealedLimitMs: 60_000 });
    expect(await ledgerReadyCheck(wrong, running).run(signal)).toEqual({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'NOT_OWNER' });
  } finally {
    await db.close();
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
