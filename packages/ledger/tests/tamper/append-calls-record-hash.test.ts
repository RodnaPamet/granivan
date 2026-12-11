// Step 0d2, spec 2.6 (the prompt's "and in ledger_append in a database test"): the append
// function computes record_hash through public.ledger_record_hash, not an inlined copy, so
// the golden vectors that test that function test what ledger_append stores. In a scratch
// database the owner replaces the hash function with one that returns 64 'f's: the next
// append as worker stores 64 'f's. With the real body restored, the next append's hash equals
// TypeScript's recordHash of its stored fields. A plpgsql body records no pg_depend row for a
// function it calls, so replace-and-observe is the evidence; the function's source naming the
// call is a second, textual signal.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { connectAs } from '../../../../tests/helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { recordHash } from '../../src/hash.ts';
import { rawAppend } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

const MIGRATION = readFileSync(path.join(REPO_ROOT, 'prisma/migrations/20261210200000_ledger_core/migration.sql'), 'utf8');
const REAL_DEFINITION = (() => {
  const m = /CREATE FUNCTION public\.ledger_record_hash\([\s\S]*?\$\$ SELECT[\s\S]*?\$\$;/.exec(MIGRATION);
  if (m === null) throw new Error('the 0d migration holds no ledger_record_hash definition');
  return m[0].replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION');
})();

test('ledger_append stores what public.ledger_record_hash returns, and the real body gives the TS hash', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const m = await t.migrator('paper', db);
      const source = await m.query<{ def: string }>(`SELECT pg_get_functiondef('public.ledger_append(text, text, integer, text, text, text, integer)'::regprocedure) AS def`);
      expect(source[0]?.def).toContain('public.ledger_record_hash(');

      await m.query(
        `CREATE OR REPLACE FUNCTION public.ledger_record_hash(
           p_chain_id text, p_seq bigint, p_prev_hash text, p_type text, p_schema_version integer,
           p_payload text, p_payload_refs text, p_written_at text, p_spool_id text) RETURNS text
           LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog, pg_temp AS $$ SELECT repeat('f', 64) $$`,
      );
      const w = await connectAs('worker', 'paper', db);
      try {
        const planted = await rawAppend(w, { chain: 'system', payload: '{"kind":"SYNTHETIC","n":null,"note":"planted hash"}' });
        expect(planted).toMatchObject({ record_hash: 'f'.repeat(64) });

        await m.query(REAL_DEFINITION);
        const real = await rawAppend(w, { chain: 'system', payload: '{"kind":"SYNTHETIC","n":null,"note":"real hash"}' });
        if (!('seq' in real)) throw new Error(`refused: ${JSON.stringify(real)}`);
        const rows = await w.query<{ prev_hash: string; spool_id: string }>(
          'SELECT r.prev_hash, r.spool_id FROM public.ledger_record r WHERE r.chain_id = $1 AND r.seq = $2::bigint',
          ['system', real.seq],
        );
        const row = rows[0] as { prev_hash: string; spool_id: string };
        expect(row.prev_hash).toBe('f'.repeat(64));
        expect(
          recordHash({
            chainId: 'system',
            seq: BigInt(real.seq),
            prevHash: row.prev_hash,
            type: 'ledger-synthetic',
            schemaVersion: 1,
            payload: '{"kind":"SYNTHETIC","n":null,"note":"real hash"}',
            payloadRefs: '[]',
            writtenAt: real.written_at,
            spoolId: row.spool_id,
          }),
        ).toBe(real.record_hash);
      } finally {
        await w.close();
      }
    }),
  );
});
