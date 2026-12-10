// Spec 2.4.8 and 3.3 (the 0H restore drill, rehearsed): with EXECUTE on ledger_append
// revoked from worker, a sealer with spooled system lines records FAILURE DB_42501 and its
// row reads UNWRITABLE within one attempt; it holds the line, never skips it. After the
// re-grant every line seals exactly once. The grant is restored in finally.
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { sealerRig, synthetic, until, verdict, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

const FN = 'public.ledger_append(text, text, integer, text, text, text, integer)';

test('revoked EXECUTE: FAILURE DB_42501, UNWRITABLE, then every line sealed exactly once after the re-grant', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const m = await t.migrator('paper', db);
      const client = dbClientAs('worker', 'paper', db);
      let rig: Awaited<ReturnType<typeof sealerRig>> | null = null;
      await m.query(`REVOKE EXECUTE ON FUNCTION ${FN} FROM worker`);
      try {
        rig = await sealerRig({ db: client, database: db, passIntervalMs: 50 });
        const name = rig.processName;
        for (let i = 0; i < 3; i++) await rig.writer.seal(synthetic('system', `revoked ${i}`));
        await until(() => rig?.events.some((e) => e.type === 'sealer.failure' && e.code === 'DB_42501') === true, 10_000, 'FAILURE DB_42501');
        await withConn('worker', 'paper', async (c) => {
          expect(await verdict(c, 'system', name)).toEqual({ verdict: 'UNWRITABLE', reason: 'LATEST_ATTEMPT_FAILED' });
          const [row] = await c.query<{ failure_code: string }>('SELECT s.failure_code FROM public.ledger_status s WHERE s.process_name = $1', [name]);
          expect(row?.failure_code).toBe('DB_42501');
        }, db);
        expect(rig.sealer.state).toBe('RUNNING');
        await m.query(`GRANT EXECUTE ON FUNCTION ${FN} TO worker`);
        await until(() => rig?.events.filter((e) => e.type === 'sealer.sealed').length === 3, 20_000, 'three sealed');
        await withConn('worker', 'paper', async (c) => {
          expect(await c.query("SELECT count(*)::int AS n FROM public.ledger_record r WHERE r.payload LIKE '%revoked %'")).toEqual([{ n: 3 }]);
          await until(async () => (await verdict(c, 'system', name)).verdict === 'WRITABLE', 5000, 'WRITABLE');
        }, db);
      } finally {
        await m.query(`GRANT EXECUTE ON FUNCTION ${FN} TO worker`);
        await rig?.close();
        await client.close();
      }
    }),
  );
});
