// X10 (Step 0d2, spec 3.3) and Step 0H-review item 3: both verifiers on every tampered chain.
// Each fixture of chain-fixtures.ts, the intact chain, a 10,005-row chain broken just past the
// first page, and the golden chain are inserted as stored rows by the superuser, each in its
// own scratch database (spool ids are unique across the table, and a broken chain must not
// outlive its case). Both CLIs (the TypeScript granivan-ledger verify and python -m
// granivan_core.ledger verify, as worker), which run the ledger_status tail cross-check
// (OD-86), print the same line, equal to the fixture's expected {result, seq, code}, and
// exit 2 on a break and 0 on an intact chain.
//
// Item 3's cases: one stored field edited (every column), a record deleted, two records
// swapped, written_at changed (alone, and rehashed), a record appended with a valid hash and
// the wrong prev_hash, and the tail truncated (by one, by four, the whole chain, TRUNCATE),
// each seen by both CLIs, with --chain and with --all. The residual cases at the end pin what
// no check here can see; the outside anchor (Steps 6a and 13d, OD-19) is their control.
import { connectAs, rolePasswordFile, runRecord, type RoleConnection, type TestDatabase } from '../../../../tests/helpers/db/harness.ts';
import { withSuperuserForTamperTest } from '../../../../tests/helpers/db/tamper.ts';
import { runPythonChild } from '../../../../tests/helpers/python-child.ts';
import { runVerifyCli } from '../lib/ledger-db.ts';
import {
  appendWrongPrev,
  buildChain,
  deleteRow,
  editAndRehash,
  editField,
  editPayload,
  editWrittenAtAndRehash,
  nonCanonicalTail,
  rewrittenLastWrittenAt,
  swapSeq,
  tailRewritten,
  truncateTail,
  type EditableField,
} from '../../src/testing/chain-fixtures.ts';
import { goldenStoredRows } from '../../src/testing/golden-chain.ts';
import type { StoredRecordRow } from '../../src/verify/verify.ts';

jest.setTimeout(240_000);

const CHAIN = 'system';
const rows = buildChain({ chainId: CHAIN, count: 12, seed: 'verifiers-agree' });

interface Verdict {
  readonly result: 'OK' | 'BREAK';
  readonly seq?: string;
  readonly code?: string;
}

type Line = Record<string, string>;
type Target = readonly ['--chain', string] | readonly ['--all'];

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

/** A status row as a sealer leaves it after sealing `sealedSeq`, inserted by the superuser. */
async function insertStatus(su: RoleConnection, sealedSeq: bigint, processName = 't-status01'): Promise<void> {
  await su.query(
    `INSERT INTO public.ledger_status (chain_id, process_name, owner_role, last_attempt, last_sealed_seq, last_success_at, sealer_seen_at, created_at)
     VALUES ($1, $2, 'worker_paper', 'SUCCESS', $3::bigint, clock_timestamp(), clock_timestamp(), clock_timestamp())`,
    [CHAIN, processName, sealedSeq.toString()],
  );
}

function tsCli(db: TestDatabase, target: Target): { lines: Line[]; exit: number | null } {
  const r = runVerifyCli(db.name, [...target]);
  return { lines: r.lines, exit: r.status };
}

async function pyCli(db: TestDatabase, target: Target): Promise<{ lines: Line[]; exit: number }> {
  const run = runRecord();
  const out = await runPythonChild({
    module: 'granivan_core.ledger',
    args: ['verify', '--database', db.name, ...target, '--host', run.host, '--port', String(run.port), '--role', 'worker', '--password-file', rolePasswordFile('worker', 'paper')],
    timeoutMs: 120_000,
  });
  if (out.code !== 0 && out.code !== 2) throw new Error(`python verify exited ${String(out.code)}: ${out.stderr.slice(-2000)}`);
  return { lines: out.stdout.split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Line), exit: out.code };
}

const verdictOf = (l: Line | undefined): Verdict | 'NO_LINE' =>
  l === undefined ? 'NO_LINE' : l['result'] === 'OK' ? { result: 'OK' } : { result: 'BREAK', seq: l['seq'] as string, code: l['code'] as string };

interface Both {
  /** The one verdict both CLIs gave for --chain (the test fails first if they differ). */
  readonly chain: Verdict | 'NO_LINE';
  readonly chainDetail: string | undefined;
  /** The same for --all, only when asked. */
  readonly all?: Verdict | 'NO_LINE';
  readonly exit: number;
}

/** Runs both CLIs and requires them to print the same lines and exit alike. */
async function both(db: TestDatabase, withAll: boolean): Promise<Both> {
  const targets: Target[] = withAll ? [['--chain', CHAIN], ['--all']] : [['--chain', CHAIN]];
  const seen: { lines: Line[]; exit: number }[] = [];
  for (const target of targets) {
    const ts = tsCli(db, target);
    const py = await pyCli(db, target);
    expect([target.join(' '), 'python', py.lines, py.exit]).toEqual([target.join(' '), 'python', ts.lines, ts.exit]);
    seen.push(py);
  }
  const [chain, all] = seen as [{ lines: Line[]; exit: number }, { lines: Line[]; exit: number } | undefined];
  if (chain.lines.length > 1) throw new Error(`--chain printed ${String(chain.lines.length)} lines`);
  return {
    chain: verdictOf(chain.lines[0]),
    chainDetail: chain.lines[0]?.['detail'],
    ...(all === undefined ? {} : { all: verdictOf(all.lines.find((l) => l['chain'] === CHAIN)) }),
    exit: chain.exit,
  };
}

async function bothVerdicts(chain: readonly StoredRecordRow[]): Promise<{ ts: Verdict | 'NO_LINE'; py: Verdict | 'NO_LINE'; exit: number }> {
  return withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      await insertAll(await t.superuserOn(db), chain);
      const b = await both(db, false);
      return { ts: b.chain, py: b.chain, exit: b.exit };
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

// ---- Step 0H-review, item 3 -------------------------------------------------------------------

const FIELDS: readonly EditableField[] = ['prevHash', 'recordHash', 'type', 'schemaVersion', 'payloadRefs', 'writtenAt', 'spoolId'];

/** Inserts `chain` (and a status row at `sealedSeq` when given), runs `tamper` as the superuser, then both CLIs. */
async function scenario(
  o: { readonly chain: readonly StoredRecordRow[]; readonly sealedSeq?: bigint; readonly withAll?: boolean },
  tamper?: (su: RoleConnection, db: TestDatabase) => Promise<void>,
): Promise<Both> {
  return withSuperuserForTamperTest((t) =>
    t.scratchDatabase('paper', async (db) => {
      const su = await t.superuserOn(db);
      await insertAll(su, o.chain);
      if (o.sealedSeq !== undefined) await insertStatus(su, o.sealedSeq);
      if (tamper !== undefined) await tamper(su, db);
      return both(db, o.withAll ?? true);
    }),
  );
}

/** The owner's DELETE of seq > keep, with the row trigger disabled for it (D5). */
async function cutAbove(su: RoleConnection, keep: number): Promise<void> {
  await su.query('ALTER TABLE public.ledger_record DISABLE TRIGGER ledger_record_append_only_row');
  try {
    await su.query('DELETE FROM public.ledger_record r WHERE r.chain_id = $1 AND r.seq > $2::bigint', [CHAIN, keep]);
  } finally {
    await su.query('ALTER TABLE public.ledger_record ENABLE TRIGGER ledger_record_append_only_row');
  }
}

// A truncation is run with --chain and --all: --all must reach a chain that has no records left.
describe('item 3: each tamper is reported by both CLIs with the expected seq and code', () => {
  test.each(FIELDS.map((f) => [f, editField(CHAIN, rows, 5, f)] as const))('one stored field edited: %s', async (_f, t) => {
    const b = await scenario({ chain: t.rows, sealedSeq: 12n, withAll: false });
    const expected = { result: 'BREAK', seq: t.expected.seq.toString(), code: t.expected.code };
    expect([b.chain, b.exit]).toEqual([expected, 2]);
  });

  test.each([
    ['a record deleted', deleteRow(CHAIN, rows, 5)],
    ['two records swapped', swapSeq(CHAIN, rows, 3)],
    ['written_at changed and the row rehashed', editWrittenAtAndRehash(CHAIN, rows, 8)],
    ['a record appended with a valid hash and the wrong prev_hash', appendWrongPrev(CHAIN, rows)],
  ])('%s', async (_name, t) => {
    const b = await scenario({ chain: t.rows, sealedSeq: 12n, withAll: false });
    const expected = { result: 'BREAK', seq: t.expected.seq.toString(), code: t.expected.code };
    expect([b.chain, b.exit]).toEqual([expected, 2]);
  });

  test.each([1, 4, 12])('the last %i record(s) deleted: TAIL_BELOW_STATUS against last_sealed_seq', async (count) => {
    const t = truncateTail(CHAIN, rows, count);
    const b = await scenario({ chain: t.rows, sealedSeq: t.sealedSeq });
    const expected = { result: 'BREAK', seq: t.expected.seq.toString(), code: t.expected.code };
    expect([b.chain, b.all, b.exit]).toEqual([expected, expected, 2]);
    expect(b.chainDetail).toMatch(t.expected.detail);
  });

  test('a TRUNCATE by the owner (statement trigger disabled): the chain is reported, under --all too', async () => {
    const b = await scenario({ chain: rows, sealedSeq: 12n }, async (su) => {
      await su.query('ALTER TABLE public.ledger_record DISABLE TRIGGER USER');
      try {
        await su.query('TRUNCATE public.ledger_record');
      } finally {
        await su.query('ALTER TABLE public.ledger_record ENABLE TRIGGER USER');
      }
    });
    const expected = { result: 'BREAK', seq: '1', code: 'LEDGER_SEQ_GAP' };
    expect([b.chain, b.all, b.exit]).toEqual([expected, expected, 2]);
  });

  test('the tail cut by the owner, then a lower SUCCESS from the sealer role itself: last_sealed_seq only rises, so the cut is seen', async () => {
    const b = await scenario({ chain: rows }, async (su, db) => {
      const worker = await connectAs('worker', 'paper', db);
      try {
        const write = (seq: number) => worker.query(`SELECT public.ledger_status_write($1, 't-status03', 'SUCCESS', $2::bigint, NULL, NULL)`, [CHAIN, seq]);
        await write(12);
        await cutAbove(su, 9);
        await write(9);
      } finally {
        await worker.close();
      }
    });
    const expected = { result: 'BREAK', seq: '10', code: 'LEDGER_SEQ_GAP' };
    expect([b.chain, b.all, b.exit]).toEqual([expected, expected, 2]);
  });

  test('the cut is seen against the highest status row of the chain, not any one row', async () => {
    const b = await scenario({ chain: rows.slice(0, 9), sealedSeq: 7n }, async (su) => insertStatus(su, 11n, 't-status02'));
    const expected = { result: 'BREAK', seq: '10', code: 'LEDGER_SEQ_GAP' };
    expect([b.chain, b.all]).toEqual([expected, expected]);
  });
});

// What no check here can see. Each passes both CLIs; each is a finding of Step 0H-review with
// its residual: the owner (migrator, or the cluster superuser) can rewrite both tables. A
// sealer's own role can no longer lower its status row: last_sealed_seq only rises. The
// control is the outside anchor of Steps 6a and 13d (OD-19), and that the owner's secret is
// mounted into no service (OD-91).
describe('residual: tampers no check can see (OD-19; the anchor of 6a and 13d)', () => {
  const ok = { result: 'OK' };

  test('the tail cut and every status row of the chain deleted by the owner', async () => {
    const b = await scenario({ chain: rows, sealedSeq: 12n }, async (su) => {
      await cutAbove(su, 9);
      await su.query('DELETE FROM public.ledger_status s WHERE s.chain_id = $1', [CHAIN]);
    });
    expect([b.chain, b.all, b.exit]).toEqual([ok, ok, 0]);
  });

  test('the tail cut and last_sealed_seq rolled back by the owner', async () => {
    const b = await scenario({ chain: rows, sealedSeq: 12n }, async (su) => {
      await cutAbove(su, 9);
      await su.query('UPDATE public.ledger_status s SET last_sealed_seq = 9 WHERE s.chain_id = $1', [CHAIN]);
    });
    expect([b.chain, b.all, b.exit]).toEqual([ok, ok, 0]);
  });

  test('a chain with no status row: a cut tail is invisible', async () => {
    const b = await scenario({ chain: truncateTail(CHAIN, rows, 3).rows });
    expect([b.chain, b.all, b.exit]).toEqual([ok, ok, 0]);
  });

  test('the tail cut and rewritten up to the old length', async () => {
    const b = await scenario({ chain: tailRewritten(CHAIN, rows, 10), sealedSeq: 12n });
    expect([b.chain, b.all, b.exit]).toEqual([ok, ok, 0]);
  });

  test("the last record's written_at changed and the record rehashed", async () => {
    const b = await scenario({ chain: rewrittenLastWrittenAt(CHAIN, rows), sealedSeq: 12n });
    expect([b.chain, b.all, b.exit]).toEqual([ok, ok, 0]);
  });
});
