// Step 0H-evidence, the scripts' smoke test: 100 synthetic records seeded into the system
// chain of a clone verify once with both verifiers; the record shapes hold to the measurement's
// description (payload sizes, a 32 KB tail, refs on some records, no blob stored).
import { systemChain } from '../../packages/ledger/src/chain-id.ts';
import { maxSeq, runVerifyCli, withConn } from '../../packages/ledger/tests/lib/ledger-db.ts';
import { dbClientAs, testDatabase } from '../../tests/helpers/db/harness.ts';
import { verifyPy } from '../drills/phase-0/lib/drill.ts';
import { rng } from '../drills/phase-0/lib/drill-rng.ts';
import { timing } from './measure-verify-lib.ts';
import { REFS_SHARE, seedSynthetic, syntheticRecord, TAIL_NOTE_CHARS, TAIL_SHARE } from './seed-synthetic.ts';

jest.setTimeout(120_000);

test('the record shapes: median near 2 KB, a 1% tail at 32 KB, refs on about 10%', () => {
  const r = rng(7);
  const records = Array.from({ length: 20_000 }, (_, i) => syntheticRecord(r, i));
  const notes = records.map((x) => (x.payload as { note: string }).note.length).sort((a, b) => a - b);
  expect(notes[notes.length / 2]).toBeGreaterThan(1800);
  expect(notes[notes.length / 2]).toBeLessThan(2200);
  const tail = notes.filter((n) => n === TAIL_NOTE_CHARS).length / notes.length;
  expect(tail).toBeGreaterThan(TAIL_SHARE / 2);
  expect(tail).toBeLessThan(TAIL_SHARE * 2);
  const withRefs = records.filter((x) => x.payloadRefs.length > 0).length / records.length;
  expect(withRefs).toBeGreaterThan(REFS_SHARE * 0.8);
  expect(withRefs).toBeLessThan(REFS_SHARE * 1.2);
});

test('the same seed gives the same payloads and refs', () => {
  const a = rng(11);
  const b = rng(11);
  for (let i = 0; i < 50; i++) expect(syntheticRecord(a, i)).toEqual(syntheticRecord(b, i));
});

test('100 seeded records verify once with both verifiers; no referenced blob exists', async () => {
  // The system chain of this worker's clone; the verifiers count every record of it.
  const database = testDatabase('paper').name;
  const before = await withConn('worker', 'paper', (c) => maxSeq(c, systemChain));
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  let report;
  try {
    report = await seedSynthetic(db, { count: 100, seed: 3, batch: 40 });
  } finally {
    await db.close();
  }
  expect(report.records).toBe(100);
  const ok = [{ chain: 'system', result: 'OK', records: String(before + 100n) }];
  const ts = runVerifyCli(database, ['--chain', 'system']);
  expect([ts.status, ts.lines]).toEqual([0, ok]);
  const py = await verifyPy(database, 'system');
  expect([py.exit, py.lines]).toEqual([0, ok]);
  // No blob behind any ref: executor reads the IBKR table, the one any role can hold a row of.
  const { refs, present } = await withConn('executor', 'paper', async (c) => {
    const rows = await c.query<{ payload_refs: string }>("SELECT r.payload_refs FROM public.ledger_record r WHERE r.chain_id = 'system' AND r.seq > $1::bigint AND r.payload_refs <> '[]'", [before.toString()]);
    const shas = rows.flatMap((r) => (JSON.parse(r.payload_refs) as { sha256: string }[]).map((x) => x.sha256));
    const found = await c.query<{ n: number }>('SELECT count(*)::int AS n FROM public.vendor_blob_ibkr b WHERE b.sha256 = ANY($1::text[])', [shas]);
    return { refs: shas.length, present: found[0]?.n };
  });
  expect(refs).toBe(report.refs);
  expect(present).toBe(0);
});

test('timing: the median of five is the third smallest, the worst the largest', () => {
  expect(timing([9, 1, 5, 3, 7])).toEqual({ runsMs: [9, 1, 5, 3, 7], medianMs: 5, worstMs: 9 });
});
