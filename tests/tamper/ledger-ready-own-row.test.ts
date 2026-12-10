// T-LED-1 (Step 0e, spec 2.7.3; OD-86; hardening H6): readyz reads the calling process's
// own ledger_status row. executor-paper's row is made stale while worker-paper's stays
// fresh on the same chain; executor-paper's ledger check reports LEDGER_UNWRITABLE
// (SEALER_STALE) until its own row is refreshed. On a scratch clone, dropped afterwards.
import { createLedgerWritableReader } from '@granivan/ledger';
import { connectAs, dbClientAs, type TestDatabase } from '../helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../helpers/db/tamper.ts';
import { ledgerReadyCheck } from '../../packages/runtime/src/ledger-ready.ts';

jest.setTimeout(60_000);

async function seen(base: 'worker' | 'executor', name: string, db: TestDatabase): Promise<void> {
  const c = await connectAs(base, 'paper', db);
  try {
    await c.query(`SELECT public.ledger_status_write('system', $1, 'SEEN', NULL::bigint, NULL, NULL)`, [name]);
  } finally {
    await c.close();
  }
}

test("another process's fresh row does not make a stale own row pass", async () => {
  await withSuperuserForTamperTest(async (t) => {
    await t.scratchDatabase('paper', async (db) => {
      await seen('executor', 'executor-paper', db);
      await seen('worker', 'worker-paper', db);
      const su = await t.superuserOn(db);
      await su.query(`UPDATE public.ledger_status SET sealer_seen_at = clock_timestamp() - interval '1 hour' WHERE chain_id = 'system' AND process_name = 'executor-paper'`);

      const executor = dbClientAs('executor', 'paper', db, { poolSize: 1 });
      try {
        const reader = createLedgerWritableReader({ db: executor, processName: 'executor-paper', sealerSeenLimitMs: 5000, oldestUnsealedLimitMs: 60_000 });
        const check = ledgerReadyCheck(reader, { exit: () => null });
        const signal = new AbortController().signal;
        expect(await check.run(signal)).toEqual({ status: 'error', code: 'LEDGER_UNWRITABLE', detail: 'SEALER_STALE' });
        // The other process's row on the same chain is fresh, read as its own role.
        const w = await connectAs('worker', 'paper', db);
        try {
          expect(await w.query(`SELECT w.verdict FROM public.ledger_writable('system', 'worker-paper', 5000, 60000) AS w`)).toEqual([{ verdict: 'WRITABLE' }]);
        } finally {
          await w.close();
        }

        await seen('executor', 'executor-paper', db);
        expect(await check.run(signal)).toEqual({ status: 'ok' });
      } finally {
        await executor.close();
      }
    });
  });
});
