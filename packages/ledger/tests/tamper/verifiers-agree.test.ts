// X10 (Step 0d2, spec 3.3): both verifiers on every tampered chain. Each fixture of
// chain-fixtures.ts (editPayload, deleteRow, swapSeq, editAndRehash, nonCanonicalTail), the
// intact chain, a 10,005-row chain broken just past the first page, and the golden chain are
// inserted as stored rows by the superuser, each in its own scratch database (spool ids are
// unique across the table, and a broken chain must not outlive its case). TypeScript's
// verifyChain and the Python CLI (python -m granivan_core.ledger verify, as worker) report the
// same {result, seq, code}, equal to the fixture's expected value; the CLI exits 2 on a break
// and 0 on an intact chain.
import { rolePasswordFile, dbClientAs, runRecord, type RoleConnection, type TestDatabase } from '../../../../tests/helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { runPythonChild } from '../../../../tests/helpers/python-child.ts';
import { buildChain, deleteRow, editAndRehash, editPayload, nonCanonicalTail, swapSeq } from '../../src/testing/chain-fixtures.ts';
import { goldenStoredRows } from '../../src/testing/golden-chain.ts';
import { postgresChainSource, verifyChain, type StoredRecordRow } from '../../src/verify/verify.ts';

jest.setTimeout(240_000);

const CHAIN = 'system';
const rows = buildChain({ chainId: CHAIN, count: 12, seed: 'verifiers-agree' });

interface Verdict {
  readonly result: 'OK' | 'BREAK';
  readonly seq?: string;
  readonly code?: string;
}

async function insertAll(su: RoleConnection, chain: readonly StoredRecordRow[]): Promise<void> {
  for (let i = 0; i < chain.length; i += 2000) {
    const part = chain.slice(i, i + 2000);
    await su.query(
      `INSERT INTO public.ledger_record (chain_id, seq, prev_hash, record_hash, type, schema_version, payload, payload_refs, written_at, spool_id)
       SELECT $1, s, p, h, t, v, pl, rf, to_timestamp(0) + (w * interval '1 microsecond'), sp
         FROM unnest($2::bigint[], $3::text[], $4::text[], $5::text[], $6::int[], $7::text[], $8::text[], $9::bigint[], $10::text[])
           AS u(s, p, h, t, v, pl, rf, w, sp)`,
      [
        CHAIN,
        part.map((r) => r.seq),
        part.map((r) => r.prevHash),
        part.map((r) => r.recordHash),
        part.map((r) => r.type),
        part.map((r) => r.schemaVersion),
        part.map((r) => r.payload),
        part.map((r) => r.payloadRefs),
        part.map((r) => r.writtenAtMicros),
        part.map((r) => r.spoolId),
      ],
    );
  }
}

async function tsVerdict(db: TestDatabase): Promise<Verdict> {
  const client = dbClientAs('worker', 'paper', db, { poolSize: 1 });
  try {
    const r = await verifyChain(postgresChainSource(client), CHAIN);
    return r.ok ? { result: 'OK' } : { result: 'BREAK', seq: r.seq.toString(), code: r.code };
  } finally {
    await client.close();
  }
}

async function pyVerdict(db: TestDatabase): Promise<{ verdict: Verdict; exit: number }> {
  const run = runRecord();
  const out = await runPythonChild({
    module: 'granivan_core.ledger',
    args: ['verify', '--database', db.name, '--chain', CHAIN, '--host', run.host, '--port', String(run.port), '--role', 'worker', '--password-file', rolePasswordFile('worker', 'paper')],
    timeoutMs: 120_000,
  });
  const lines = out.stdout.split('\n').filter((l) => l !== '');
  if (lines.length !== 1) throw new Error(`python verify printed ${String(lines.length)} lines (exit ${String(out.code)}): ${out.stderr.slice(-2000)}`);
  const o = JSON.parse(lines[0] as string) as { result: 'OK' | 'BREAK'; seq?: string; code?: string };
  return { verdict: o.result === 'OK' ? { result: 'OK' } : { result: 'BREAK', seq: o.seq as string, code: o.code as string }, exit: out.code };
}

async function bothVerdicts(chain: readonly StoredRecordRow[]): Promise<{ ts: Verdict; py: Verdict; exit: number }> {
  return withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      await insertAll(await t.superuserOn(db), chain);
      const ts = await tsVerdict(db);
      const { verdict: py, exit } = await pyVerdict(db);
      return { ts, py, exit };
    }),
  );
}

test('the intact chain: OK in both, exit 0', async () => {
  const { ts, py, exit } = await bothVerdicts(rows);
  expect([ts, py, exit]).toEqual([{ result: 'OK' }, { result: 'OK' }, 0]);
});

test.each([
  ['editPayload', editPayload(CHAIN, rows, 4)],
  ['deleteRow', deleteRow(CHAIN, rows, 5)],
  ['swapSeq', swapSeq(CHAIN, rows, 3)],
  ['editAndRehash', editAndRehash(CHAIN, rows, 6)],
  ['nonCanonicalTail', nonCanonicalTail(CHAIN, rows, 7)],
])('%s: the same first break in both, the expected one, exit 2', async (_name, t) => {
  const { ts, py, exit } = await bothVerdicts(t.rows);
  const expected = { result: 'BREAK', seq: t.expected.seq.toString(), code: t.expected.code };
  expect([ts, py, exit]).toEqual([expected, expected, 2]);
});

test('a break just past the first page (row 10,001 of 10,005) is the same in both', async () => {
  const long = buildChain({ chainId: CHAIN, count: 10_005, seed: 'verifiers-agree-long' });
  const t = editPayload(CHAIN, long, 10_001);
  expect(t.expected.seq).toBe(10_001n);
  const { ts, py, exit } = await bothVerdicts(t.rows);
  const expected = { result: 'BREAK', seq: '10001', code: t.expected.code };
  expect([ts, py, exit]).toEqual([expected, expected, 2]);
});

test('the golden chain, stored, is OK in both', async () => {
  const { ts, py, exit } = await bothVerdicts(goldenStoredRows());
  expect([ts, py, exit]).toEqual([{ result: 'OK' }, { result: 'OK' }, 0]);
});
