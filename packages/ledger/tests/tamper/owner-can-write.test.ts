// Spec 2.1.3, 3.3 and 8.1 D5 (F25): the residual risk, recorded so it cannot be ticked
// away. The table owner migrator_<b> CAN insert a correctly chained row without
// ledger_append (and the verifier passes it), and CAN disable the append-only trigger and
// UPDATE. No trigger or grant inside the database stops the owner; the controls are
// procedural (its secret is mounted into no service, OD-91) and the outside anchor (6a,
// 13d). If ownership ever changes (D5), this is the test that must flip.
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { rawAppend } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

test('the owner\'s direct chained INSERT and its DISABLE TRIGGER + UPDATE succeed', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const su = await t.superuserOn(db);
      expect(await rawAppend(su, { chain: 'system' })).toHaveProperty('seq');
      const m = await t.migrator('paper', db);
      await m.query(
        `WITH last AS (SELECT r.seq, r.record_hash FROM public.ledger_record r WHERE r.chain_id = 'system' ORDER BY r.seq DESC LIMIT 1),
              f AS (SELECT 'system'::text AS chain_id, last.seq + 1 AS seq, last.record_hash AS prev_hash, 'ledger-synthetic'::text AS type,
                           1 AS schema_version, '{"kind":"SYNTHETIC","note":"forged by the owner"}'::text AS payload, '[]'::text AS refs,
                           date_trunc('second', clock_timestamp()) AS at, gen_random_uuid()::text AS spool_id FROM last)
         INSERT INTO public.ledger_record (chain_id, seq, prev_hash, record_hash, type, schema_version, payload, payload_refs, written_at, spool_id)
         SELECT f.chain_id, f.seq, f.prev_hash,
                public.ledger_record_hash(f.chain_id, f.seq, f.prev_hash, f.type, f.schema_version, f.payload, f.refs, public.ledger_instant_text(f.at), f.spool_id),
                f.type, f.schema_version, f.payload, f.refs, f.at, f.spool_id FROM f`,
      );
      const client = dbClientAs('worker', 'paper', db);
      try {
        expect(await verifyChain(postgresChainSource(client), 'system')).toMatchObject({ ok: true, records: 2n });
      } finally {
        await client.close();
      }
      await m.query('ALTER TABLE public.ledger_record DISABLE TRIGGER USER');
      try {
        await m.query(`UPDATE public.ledger_record SET payload = '{"kind":"SYNTHETIC","note":"rewritten"}' WHERE chain_id = 'system' AND seq = 1`);
      } finally {
        await m.query('ALTER TABLE public.ledger_record ENABLE TRIGGER USER');
      }
      expect(await m.query("SELECT r.payload FROM public.ledger_record r WHERE r.chain_id = 'system' AND r.seq = 1")).toEqual([
        { payload: '{"kind":"SYNTHETIC","note":"rewritten"}' },
      ]);
    }),
  );
});
