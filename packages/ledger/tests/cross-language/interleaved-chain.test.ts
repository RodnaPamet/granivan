// X1 (Step 0d2, spec 2.5.1): one chain, `system`, sealed from both languages.
//   A. 400 records in strict alternation: TS sealInTransaction, then the Python driver's
//      seal_in_transaction; the stored order alternates exactly.
//   B. 600 records under contention: two TS and two Python connections, 150 each, started
//      in the same tick after both sides prepared (a start barrier); no gap, each spool id
//      once, and the origin switches at least 20 times.
//   C. 200 records through the spools: a TS writer with its sealer and a Python writer with
//      its child sealer, 100 each, concurrently.
// Then both verifiers pass the whole chain with the same count and last hash, and every row
// sealed here has one hash in three implementations: TS recordHash, Python record_hash (the
// driver) and SQL public.ledger_record_hash.
import { dbClientAs, rolePasswordFile, runRecord, testDatabase, type RoleConnection } from '../../../../tests/helpers/db/harness.ts';
import { runPythonChild, type JsonLineChild } from '../../../../tests/helpers/python-child.ts';
import { sealInTransaction } from '../../src/append.ts';
import { systemChain } from '../../src/chain-id.ts';
import { recordHash } from '../../src/hash.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { maxSeq, withConn } from '../lib/ledger-db.ts';
import { spoolPhase } from './spool-phase.ts';
import { startDriver } from './driver.ts';

jest.setTimeout(180_000);

const payload = (note: string) => ({ kind: 'SYNTHETIC', note, n: null });
const record = (note: string) => ({ chain_id: 'system', type: 'ledger-synthetic', schema_version: 1, payload: payload(note), payload_refs: [] });

let driver: JsonLineChild;
const ts1 = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
const ts2 = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
beforeAll(async () => {
  driver = startDriver();
  const run = runRecord();
  const connect = { cmd: 'connect', host: run.host, port: run.port, database: testDatabase('paper').name, role_base: 'worker', binding: 'paper', password_file: rolePasswordFile('worker', 'paper') };
  expect(await driver.send({ ...connect, count: 3 })).toEqual({ ok: true, connections: 3 });
});
afterAll(async () => {
  await driver.close();
  await ts1.close();
  await ts2.close();
});

const tsSeal = async (client: typeof ts1, note: string): Promise<{ spoolId: string; seq: bigint }> => {
  const s = await client.transaction((tx) => sealInTransaction(tx, { chainId: systemChain, type: 'ledger-synthetic', schemaVersion: 1, payload: payload(note), payloadRefs: [] }, LEDGER_RECORD_TYPES, { lockTimeoutMs: 10_000 }));
  return { spoolId: s.spoolId, seq: s.seq };
};

interface Stored {
  seq: string;
  prev_hash: string;
  record_hash: string;
  type: string;
  schema_version: number;
  payload: string;
  payload_refs: string;
  written_at: string;
  spool_id: string;
}

async function storedAfter(c: RoleConnection, after: bigint): Promise<Stored[]> {
  return c.query<Stored & Record<string, unknown>>(
    `SELECT r.seq::text AS seq, r.prev_hash, r.record_hash, r.type, r.schema_version, r.payload, r.payload_refs,
            public.ledger_instant_text(r.written_at) AS written_at, r.spool_id
       FROM public.ledger_record r WHERE r.chain_id = 'system' AND r.seq > $1::bigint ORDER BY r.seq`,
    [after.toString()],
  );
}

test('1,200 records from both languages on one chain; both verifiers agree; three hashes agree on every row', async () => {
  const start = await withConn('worker', 'paper', (c) => maxSeq(c, 'system'));
  const origin = new Map<string, 'ts' | 'py'>();

  // A: strict alternation.
  for (let i = 0; i < 200; i++) {
    const t = await tsSeal(ts1, `A ts ${String(i)}`);
    origin.set(t.spoolId, 'ts');
    const p = await driver.send({ cmd: 'seal', conn: 0, record: record(`A py ${String(i)}`) });
    expect(p).toMatchObject({ ok: true });
    origin.set(p['spool_id'] as string, 'py');
  }
  const afterA = await withConn('worker', 'paper', (c) => storedAfter(c, start));
  expect(afterA).toHaveLength(400);
  expect(afterA.map((r) => origin.get(r.spool_id))).toEqual(Array.from({ length: 400 }, (_, i) => (i % 2 === 0 ? 'ts' : 'py')));

  // B: contention, behind a start barrier.
  const loop = (conn: number) => ({ conn, records: Array.from({ length: 150 }, (_, i) => record(`B py c${String(conn)} ${String(i)}`)) });
  expect(await driver.send({ cmd: 'prepare_concurrent', loops: [loop(1), loop(2)], lock_timeout_ms: 10_000 })).toEqual({ ok: true, ready: true });
  const tsLoop = async (client: typeof ts1, tag: string) => {
    const out: string[] = [];
    for (let i = 0; i < 150; i++) out.push((await tsSeal(client, `B ts ${tag} ${String(i)}`)).spoolId);
    return out;
  };
  const go = driver.send({ cmd: 'go' });
  const [tsA, tsB, py] = await Promise.all([tsLoop(ts1, 'a'), tsLoop(ts2, 'b'), go]);
  for (const id of [...tsA, ...tsB]) origin.set(id, 'ts');
  expect(py).toMatchObject({ ok: true });
  for (const results of py['results'] as { spool_id: string }[][]) for (const r of results) origin.set(r.spool_id, 'py');
  const afterB = await withConn('worker', 'paper', (c) => storedAfter(c, start));
  expect(afterB).toHaveLength(1000);
  const phaseB = afterB.slice(400);
  expect(phaseB.map((r) => BigInt(r.seq))).toEqual(Array.from({ length: 600 }, (_, i) => start + 401n + BigInt(i)));
  expect(new Set(phaseB.map((r) => r.spool_id)).size).toBe(600);
  const origins = phaseB.map((r) => origin.get(r.spool_id));
  expect(origins.every((o) => o !== undefined)).toBe(true);
  const switches = origins.filter((o, i) => i > 0 && o !== origins[i - 1]).length;
  expect(switches).toBeGreaterThanOrEqual(20);

  // C: the spools.
  await spoolPhase(100);
  const all = await withConn('worker', 'paper', (c) => storedAfter(c, start));
  expect(all).toHaveLength(1200);

  // Both verifiers over the whole chain: the same count and the same last hash.
  const tsResult = await verifyChain(postgresChainSource(ts1), 'system');
  expect(tsResult.ok).toBe(true);
  const run = runRecord();
  const out = await runPythonChild({
    module: 'granivan_core.ledger',
    args: ['verify', '--database', testDatabase('paper').name, '--chain', 'system', '--host', run.host, '--port', String(run.port), '--role', 'worker', '--password-file', rolePasswordFile('worker', 'paper')],
    timeoutMs: 120_000,
  });
  expect(out.code).toBe(0);
  const py1 = JSON.parse(out.stdout.trim()) as { result: string; records: string; last_hash?: string };
  if (tsResult.ok) expect({ result: py1.result, records: py1.records }).toEqual({ result: 'OK', records: tsResult.records.toString() });

  // Three hashes on every row sealed here.
  const fields = all.map((r) => ({ ...r, chain_id: 'system', schema_version: String(r.schema_version) }));
  const pyHashes = await driver.send({ cmd: 'hash', rows: fields });
  expect(pyHashes).toMatchObject({ ok: true });
  const sqlHashes = await withConn('worker', 'paper', async (c) => {
    const rows = await c.query<{ h: string }>(
      `SELECT public.ledger_record_hash('system', r.seq, r.prev_hash, r.type, r.schema_version, r.payload, r.payload_refs,
              public.ledger_instant_text(r.written_at), r.spool_id) AS h
         FROM public.ledger_record r WHERE r.chain_id = 'system' AND r.seq > $1::bigint ORDER BY r.seq`,
      [start.toString()],
    );
    return rows.map((r) => r.h);
  });
  const tsHashes = all.map((r) =>
    recordHash({ chainId: 'system', seq: BigInt(r.seq), prevHash: r.prev_hash, type: r.type, schemaVersion: r.schema_version, payload: r.payload, payloadRefs: r.payload_refs, writtenAt: r.written_at, spoolId: r.spool_id }),
  );
  const stored = all.map((r) => r.record_hash);
  expect(tsHashes).toEqual(stored);
  expect(pyHashes['hashes']).toEqual(stored);
  expect(sqlHashes).toEqual(stored);
});
