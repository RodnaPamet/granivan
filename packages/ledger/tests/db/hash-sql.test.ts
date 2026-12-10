// Spec 2.2 and 3.2: the SQL hash function is the third implementation of the vectors; a
// stored row's hash equals the TypeScript hash of its stored fields; and a jsonb round
// trip changes the stored bytes, so the payload column must be text.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { pgErrorOf } from '@granivan/db';
import { systemChain } from '../../src/chain-id.ts';
import { recordHash } from '../../src/hash.ts';
import { seal, synthetic, withConn, writtenAtOf } from '../lib/ledger-db.ts';

jest.setTimeout(30_000);

interface HashCase {
  name: string;
  fields: Record<string, string>;
  record_hash: string;
}
const cases = (JSON.parse(readFileSync(join(REPO_ROOT, 'evals/ledger/record-hash-v1.json'), 'utf8')) as { cases: HashCase[] }).cases;

test('public.ledger_record_hash equals every vector', async () => {
  await withConn('worker', 'paper', async (c) => {
    for (const k of cases) {
      const f = k.fields;
      const [row] = await c.query<{ h: string }>(
        'SELECT public.ledger_record_hash($1, $2::bigint, $3, $4, $5::integer, $6, $7, $8, $9) AS h',
        [f['chain_id'], f['seq'], f['prev_hash'], f['type'], f['schema_version'], f['payload'], f['payload_refs'], f['written_at'], f['spool_id']],
      );
      expect([k.name, row?.h]).toEqual([k.name, k.record_hash]);
    }
  });
});

test('a stored row\'s record_hash equals the TypeScript hash of its stored fields', async () => {
  const db = dbClientAs('worker', 'paper');
  try {
    const s = await seal(db, synthetic(systemChain, 'é 中 😀 \u0000 hash-sql'));
    await withConn('worker', 'paper', async (c) => {
      const [r] = await c.query<{ prev_hash: string; record_hash: string; payload: string; payload_refs: string; spool_id: string }>(
        'SELECT r.prev_hash, r.record_hash, r.payload, r.payload_refs, r.spool_id FROM public.ledger_record r WHERE r.spool_id = $1',
        [s.spoolId],
      );
      if (r === undefined) throw new Error('no row');
      const ts = recordHash({
        chainId: 'system',
        seq: s.seq,
        prevHash: r.prev_hash,
        type: 'ledger-synthetic',
        schemaVersion: 1,
        payload: r.payload,
        payloadRefs: r.payload_refs,
        writtenAt: (await writtenAtOf(c, s.spoolId)).toString(),
        spoolId: r.spool_id,
      });
      expect(ts).toBe(r.record_hash);
      expect(s.recordHash).toBe(r.record_hash);
    });
  } finally {
    await db.close();
  }
});

test('text storage is required: jsonb reorders and respaces canonical text, and refuses \\u0000', async () => {
  await withConn('worker', 'paper', async (c) => {
    const canonical = '{"a":"x","b":1}';
    const [r] = await c.query<{ back: string; json_back: string }>('SELECT ($1::text::jsonb)::text AS back, ($1::text::json)::text AS json_back', [canonical]);
    expect(r?.back).not.toBe(canonical);
    expect(r?.json_back).toBe(canonical);
    let refused: string | null = null;
    try {
      await c.query('SELECT ($1::text::jsonb)::text', ['{"a":"\\u0000"}']);
    } catch (err) {
      refused = pgErrorOf(err).sqlstate;
    }
    expect(refused).toBe('22P05');
  });
});
