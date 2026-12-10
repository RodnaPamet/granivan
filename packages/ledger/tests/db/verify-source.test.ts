// Spec 2.7 and 3.2 (F20): the real page query returns rows in numeric seq order across the
// 9 -> 10 and 19 -> 20 boundaries, so a whole chain verifies page by page; a mutant source
// that sorts by the text column reports a false gap at 10, so this test can fail.
// nextChains walks chains once each, in order.
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import type { ChainPageSource, StoredRecordRow } from '../../src/verify/verify.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { accountId, seal, synthetic, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(30_000);

test('25 appends then the whole chain verifies in pages of 5; a text-sorted mutant reports LEDGER_SEQ_GAP at 10', async () => {
  const chain = await accountId('fixture-8');
  const db = dbClientAs('worker', 'paper');
  try {
    for (let i = 0; i < 25; i++) await seal(db, synthetic(chain, `verify-source ${i}`, i));
    await seal(db, synthetic('system', 'verify-source system'));
    const source = postgresChainSource(db);
    const pages: string[][] = [];
    const counting: ChainPageSource = {
      ...source,
      readPage: async (c, after, limit) => {
        const rows = await source.readPage(c, after, limit);
        pages.push(rows.map((r) => r.seq));
        return rows;
      },
    };
    const r = await verifyChain(counting, chain, 5);
    expect(r.ok).toBe(true);
    const flat = pages.flat().map(Number);
    expect(flat).toEqual(Array.from({ length: flat.length }, (_, i) => i + 1));
    expect(flat.length).toBeGreaterThanOrEqual(25);

    // The mutant: the same query with ORDER BY the text output column (the F20 trap).
    const mutant: ChainPageSource = {
      ...source,
      readPage: async (c, after, limit) => {
        const rows = await withConn('worker', 'paper', (conn) =>
          conn.query<{ seq: string; prev_hash: string; record_hash: string; type: string; schema_version: number; payload: string; payload_refs: string; us: string; spool_id: string }>(
            `SELECT r.seq::text AS seq, r.prev_hash, r.record_hash, r.type, r.schema_version, r.payload, r.payload_refs,
                    ((EXTRACT(EPOCH FROM r.written_at) * 1000000)::numeric(30,0))::text AS us, r.spool_id
               FROM public.ledger_record r WHERE r.chain_id = $1 AND r.seq > $2::bigint ORDER BY seq LIMIT $3`,
            [c, after.toString(), limit],
          ),
        );
        return rows.map(
          (x): StoredRecordRow => ({
            seq: x.seq, prevHash: x.prev_hash, recordHash: x.record_hash, type: x.type, schemaVersion: x.schema_version,
            payload: x.payload, payloadRefs: x.payload_refs, writtenAtMicros: x.us, spoolId: x.spool_id,
          }),
        );
      },
    };
    const m = await verifyChain(mutant, chain, 5);
    expect(m.ok ? null : [m.seq, m.code]).toEqual([10n, 'LEDGER_SEQ_GAP']);

    // nextChains with limit 1 visits system and the account once each, in strictly increasing order.
    const seen: string[] = [];
    let after: string | null = null;
    for (;;) {
      const next: readonly string[] = await source.nextChains(after, 1);
      if (next.length === 0) break;
      seen.push(next[0] as string);
      after = next[0] as string;
    }
    expect(seen).toContain('system');
    expect(seen).toContain(chain);
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual(seen);
  } finally {
    await db.close();
  }
});
