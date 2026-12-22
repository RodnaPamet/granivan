// Spec 2.3, 2.4.8 and 3.3 (F27): a database clock behind the chain's last written_at is
// LEDGER_CLOCK_REGRESSION. A sealer retries it (FAILURE recorded, the row UNWRITABLE, never
// HALTED) and seals the line exactly once when the clock passes. A failure after a step
// back is not hidden behind an earlier success that carries a later time.
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { LedgerDbError } from '../../src/codes.ts';
import { accountId, seal, sealerRig, synthetic, until, verdict, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

const FORGE = `INSERT INTO public.ledger_record (chain_id, seq, prev_hash, record_hash, type, schema_version, payload, payload_refs, written_at, spool_id)
  VALUES ($1, 1, repeat('0', 64), repeat('0', 64), 'ledger-synthetic', 1, '{"kind":"SYNTHETIC","note":"future"}', '[]',
          clock_timestamp() + $2::interval, gen_random_uuid()::text)`;

test('sealInTransaction behind a row an hour ahead is LEDGER_CLOCK_REGRESSION', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const chain = await accountId('fixture-1', db);
      const su = await t.superuserOn(db);
      await su.query(FORGE, [chain, '1 hour']);
      const client = dbClientAs('worker', 'paper', db);
      try {
        let err: unknown;
        try {
          await seal(client, synthetic(chain, 'behind'));
        } catch (e) {
          err = e;
        }
        expect(err).toBeInstanceOf(LedgerDbError);
        expect((err as LedgerDbError).code).toBe('LEDGER_CLOCK_REGRESSION');
      } finally {
        await client.close();
      }
    }),
  );
});

test('a sealer behind a row 3 s ahead records FAILURE, is not HALTED, and seals the line once after the clock passes', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const chain = await accountId('fixture-2', db);
      const su = await t.superuserOn(db);
      await su.query(FORGE, [chain, '3 seconds']);
      const client = dbClientAs('worker', 'paper', db);
      const rig = await sealerRig({ db: client, database: db, passIntervalMs: 100 });
      try {
        await rig.writer.seal(synthetic(chain, 'waits for the clock'));
        await until(() => rig.events.some((e) => e.type === 'sealer.failure' && e.code === 'LEDGER_CLOCK_REGRESSION'), 10_000, 'a FAILURE');
        // The sealer emits its failure event before it writes the FAILURE status row, so
        // wait for the row before reading its verdict. Once written, it must say UNWRITABLE.
        await withConn('worker', 'paper', async (c) => {
          await until(async () => (await verdict(c, chain, rig.processName)).reason !== 'NO_ROW', 10_000, 'the FAILURE status row');
          expect(await verdict(c, chain, rig.processName)).toEqual({ verdict: 'UNWRITABLE', reason: 'LATEST_ATTEMPT_FAILED' });
        }, db);
        expect(rig.sealer.state).toBe('RUNNING');
        await until(() => rig.events.some((e) => e.type === 'sealer.sealed'), 20_000, 'sealed after the clock passed');
        expect(rig.events.filter((e) => e.type === 'sealer.sealed')).toHaveLength(1);
        await withConn('worker', 'paper', async (c) => {
          expect(await c.query("SELECT count(*)::int AS n FROM public.ledger_record r WHERE r.payload LIKE '%waits for the clock%'")).toEqual([{ n: 1 }]);
          expect(await verdict(c, chain, rig.processName)).toEqual({ verdict: 'WRITABLE', reason: 'OK' });
        }, db);
      } finally {
        await rig.close();
        await client.close();
      }
    }),
  );
});

test('inverted times: a FAILURE after a SUCCESS stamped an hour ahead still reads LATEST_ATTEMPT_FAILED', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const name = 't-inverted';
      await withConn('worker', 'paper', (c) => c.query("SELECT public.ledger_status_write('system', $1, 'SUCCESS', 1, NULL, NULL)", [name]), db);
      const su = await t.superuserOn(db);
      await su.query("UPDATE public.ledger_status SET last_success_at = clock_timestamp() + interval '1 hour' WHERE process_name = $1", [name]);
      await withConn('worker', 'paper', async (c) => {
        await c.query("SELECT public.ledger_status_write('system', $1, 'FAILURE', NULL, 'LEDGER_CLOCK_REGRESSION', NULL)", [name]);
        expect(await verdict(c, 'system', name)).toEqual({ verdict: 'UNWRITABLE', reason: 'LATEST_ATTEMPT_FAILED' });
      }, db);
    }),
  );
});
