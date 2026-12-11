// X2 (Step 0d2, spec 2.5.3): a record sealed from Python whose note holds decimal strings that
// differ from their float forms (0.1 + 0.2, 2.675 and 1.005 rounded half up, 1e-8) is stored
// with exactly that text; TypeScript verifies the chain and recomputes the stored hash; and
// TypeScript's Dec builds the same note, so prepareRecord gives the same payload text. A
// payload holding a Python float or decimal.Decimal is refused with CANONICAL_VALUE_REFUSED by
// prepare_record itself.
import { Dec } from '@granivan/core';
import { dbClientAs, rolePasswordFile, runRecord, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import type { JsonLineChild } from '../../../../tests/helpers/python-child.ts';
import { recordHash } from '../../src/hash.ts';
import { prepareRecord } from '../../src/record.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { withConn } from '../lib/ledger-db.ts';
import { startDriver } from './driver.ts';

jest.setTimeout(60_000);

const NOTE = '0.3 2.68 1.01 0.00000001';

let driver: JsonLineChild;
beforeAll(async () => {
  driver = startDriver();
  const run = runRecord();
  const db = testDatabase('paper');
  const r = await driver.send({ cmd: 'connect', host: run.host, port: run.port, database: db.name, role_base: 'worker', binding: 'paper', password_file: rolePasswordFile('worker', 'paper') });
  expect(r).toMatchObject({ ok: true });
});
afterAll(async () => {
  await driver.close();
});

test('the Python note is the decimal forms, and TypeScript builds the same', async () => {
  expect(await driver.send({ cmd: 'decimal_note' })).toEqual({ ok: true, note: NOTE });
  const ts = [
    Dec.parse('0.1').plus(Dec.parse('0.2')).toString(),
    Dec.parse('2.675').roundTo(2, 'HALF_UP').toString(),
    Dec.parse('1.005').roundTo(2, 'HALF_UP').toString(),
    Dec.parse('0.00000001').toString(),
  ].join(' ');
  expect(ts).toBe(NOTE);
  expect(String(0.1 + 0.2)).not.toBe('0.3');
});

test('sealed from Python, stored as that text; TypeScript verifies and recomputes the hash', async () => {
  const payload = { kind: 'SYNTHETIC', note: NOTE, n: null };
  const sealed = await driver.send({ cmd: 'seal', record: { chain_id: 'system', type: 'ledger-synthetic', schema_version: 1, payload, payload_refs: [] } });
  expect(sealed).toMatchObject({ ok: true });
  const tsText = prepareRecord({ chainId: 'system' as never, type: 'ledger-synthetic', schemaVersion: 1, payload, payloadRefs: [] }, LEDGER_RECORD_TYPES).payloadText;
  await withConn('worker', 'paper', async (c) => {
    const rows = await c.query<{ seq: string; prev_hash: string; record_hash: string; payload: string; payload_refs: string; us: string; spool_id: string }>(
      `SELECT r.seq::text AS seq, r.prev_hash, r.record_hash, r.payload, r.payload_refs, r.spool_id,
              ((EXTRACT(EPOCH FROM r.written_at) * 1000000)::numeric(30,0))::text AS us
         FROM public.ledger_record r WHERE r.spool_id = $1`,
      [sealed['spool_id']],
    );
    const row = rows[0];
    if (row === undefined) throw new Error('no row');
    expect(row.payload).toContain(NOTE);
    expect(row.payload).toBe(tsText);
    expect(
      recordHash({
        chainId: 'system',
        seq: BigInt(row.seq),
        prevHash: row.prev_hash,
        type: 'ledger-synthetic',
        schemaVersion: 1,
        payload: row.payload,
        payloadRefs: row.payload_refs,
        writtenAt: sealed['written_at'] as string,
        spoolId: row.spool_id,
      }),
    ).toBe(row.record_hash);
  });
  const client = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  try {
    expect(await verifyChain(postgresChainSource(client), 'system')).toMatchObject({ ok: true });
  } finally {
    await client.close();
  }
});

test.each(['float', 'decimal'])('a Python %s in a payload is CANONICAL_VALUE_REFUSED by prepare_record', async (which) => {
  expect(await driver.send({ cmd: 'prepare_native', which })).toEqual({ ok: false, stage: 'prepare', code: 'CANONICAL_VALUE_REFUSED' });
});
