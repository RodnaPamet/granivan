// Spec 3.3 (Step 0d tests, §13.6): each case in its own scratch database. The superuser
// inserts a fixed chain (buildChain); the verify CLI passes it. Then, with the row trigger
// disabled (re-enabled in finally), an edit, a deleted middle row, a reorder, an edit
// rehashed, and a non-canonical payload with the tail rehashed are each reported with
// chain, seq and code, exit 2. A deleted LAST row is invisible to the hash chain, and the
// CLI's tail cross-check against ledger_status reports it.
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { dbClientAs, type RoleConnection } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import type { StoredRecordRow } from '../../src/verify/verify.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { buildChain, deleteRow, editAndRehash, editPayload, nonCanonicalTail, swapSeq, type Tampered } from '../../src/testing/chain-fixtures.ts';
import { insertRows, runVerifyCli, sealerRig, synthetic, until } from '../lib/ledger-db.ts';

jest.setTimeout(120_000);

const CHAIN = systemChain;
const good = buildChain({ chainId: CHAIN, count: 12, seed: 'tamper-detect' });

/** Replaces the stored rows that differ from `good` with the tampered ones, the row trigger disabled. */
async function apply(su: RoleConnection, t: readonly StoredRecordRow[]): Promise<void> {
  const changed = new Set<string>();
  for (const g of good) {
    const now = t.find((r) => r.spoolId === g.spoolId);
    if (now === undefined || JSON.stringify(now) !== JSON.stringify(g)) changed.add(g.seq);
  }
  for (const r of t) if (!good.some((g) => JSON.stringify(g) === JSON.stringify(r))) changed.add(r.seq);
  await su.query('ALTER TABLE public.ledger_record DISABLE TRIGGER ledger_record_append_only_row');
  try {
    await su.query('DELETE FROM public.ledger_record r WHERE r.chain_id = $1 AND r.seq = ANY($2::bigint[])', [CHAIN, [...changed]]);
    await insertRows(
      su,
      CHAIN,
      t.filter((r) => changed.has(r.seq)),
    );
  } finally {
    await su.query('ALTER TABLE public.ledger_record ENABLE TRIGGER ledger_record_append_only_row');
  }
}

const cases: [string, Tampered][] = [
  ['an edited payload', editPayload(CHAIN, good, 4)],
  ['a deleted middle row', deleteRow(CHAIN, good, 5)],
  ['two rows reordered', swapSeq(CHAIN, good, 3)],
  ['an edit with its own hash recomputed', editAndRehash(CHAIN, good, 6)],
  ['a non-canonical payload with the tail rehashed', nonCanonicalTail(CHAIN, good, 7)],
];

test('the fixed chain verifies: exit 0 for --chain and --all', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const su = await t.superuserOn(db);
      await insertRows(su, CHAIN, good);
      const one = runVerifyCli(db.name, ['--chain', CHAIN]);
      expect([one.status, one.lines]).toEqual([0, [{ chain: CHAIN, result: 'OK', records: '12' }]]);
      const all = runVerifyCli(db.name, ['--all']);
      expect([all.status, all.lines]).toEqual([0, [{ chain: CHAIN, result: 'OK', records: '12' }]]);
    }),
  );
});

test.each(cases)('%s is detected with chain, seq and code (exit 2)', async (_name, tampered) => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const su = await t.superuserOn(db);
      await insertRows(su, CHAIN, good);
      await apply(su, tampered.rows);
      const r = runVerifyCli(db.name, ['--chain', CHAIN]);
      expect(r.status).toBe(2);
      expect(r.lines).toHaveLength(1);
      expect(r.lines[0]).toMatchObject({ chain: CHAIN, result: 'BREAK', seq: tampered.expected.seq.toString(), code: tampered.expected.code });
      const all = runVerifyCli(db.name, ['--all']);
      expect([all.status, all.lines[0]?.['code']]).toEqual([2, tampered.expected.code]);
    }),
  );
});

test('a deleted last row passes verifyChain (a hash chain cannot see it) and the CLI\'s tail cross-check reports TAIL_BELOW_STATUS', async () => {
  await withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const client = dbClientAs('worker', 'paper', db);
      const rig = await sealerRig({ db: client, database: db });
      try {
        for (let i = 0; i < 3; i++) await rig.writer.seal(synthetic(CHAIN, `tail ${i}`));
        await until(() => rig.events.filter((e) => e.type === 'sealer.sealed').length === 3, 10_000, 'three sealed');
      } finally {
        await rig.close();
      }
      const su = await t.superuserOn(db);
      await su.query('ALTER TABLE public.ledger_record DISABLE TRIGGER ledger_record_append_only_row');
      try {
        await su.query("DELETE FROM public.ledger_record r WHERE r.chain_id = 'system' AND r.seq = (SELECT max(x.seq) FROM public.ledger_record x WHERE x.chain_id = 'system')");
      } finally {
        await su.query('ALTER TABLE public.ledger_record ENABLE TRIGGER ledger_record_append_only_row');
      }
      try {
        expect((await verifyChain(postgresChainSource(client), CHAIN)).ok).toBe(true);
      } finally {
        await client.close();
      }
      const r = runVerifyCli(db.name, ['--chain', CHAIN]);
      expect(r.status).toBe(2);
      expect(r.lines[0]).toMatchObject({ chain: CHAIN, result: 'BREAK', seq: '3', code: 'LEDGER_SEQ_GAP' });
      expect(r.lines[0]?.['detail']).toMatch(/^TAIL_BELOW_STATUS/);
    }),
  );
});
