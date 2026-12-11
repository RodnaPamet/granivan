// Step 0d2, spec 2.6: the SQL record hash, public.ledger_record_hash, called as worker with
// each golden record's fields, gives the 20 hashes the stdlib author recorded: the third
// implementation beside TypeScript's and Python's. (tamper/append-calls-record-hash.test.ts
// shows ledger_append stores what this function returns.)
import { GOLDEN } from '../../src/testing/golden-chain.ts';
import { withConn } from '../lib/ledger-db.ts';

test('public.ledger_record_hash gives the 20 golden hashes', async () => {
  await withConn('worker', 'paper', async (c) => {
    const got: string[] = [];
    for (const r of GOLDEN) {
      const rows = await c.query<{ h: string }>(
        'SELECT public.ledger_record_hash($1::text, $2::bigint, $3::text, $4::text, $5::integer, $6::text, $7::text, $8::text, $9::text) AS h',
        [r.chain_id, r.seq, r.prev_hash, r.type, r.schema_version, r.payload, r.payload_refs, r.written_at, r.spool_id],
      );
      got.push((rows[0] as { h: string }).h);
    }
    expect(got).toEqual(GOLDEN.map((r) => r.record_hash));
  });
});
