// X9 (Step 0d2, spec 3.3): vendor bytes written by one language are read by the other, as
// validator (the role that holds the IBKR table's grants): a Python put is read by TS get and
// has; a TS put is read by Python; an absent hash is BLOB_ABSENT in both; the hash each side
// returns is the same.
import { createHash, randomBytes } from 'node:crypto';
import { dbClientAs, rolePasswordFile, runRecord, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import type { JsonLineChild } from '../../../../tests/helpers/python-child.ts';
import { BLOB_ABSENT, createVendorBlobStore } from '../../src/vendor-blob.ts';
import { startDriver } from './driver.ts';

jest.setTimeout(60_000);

let driver: JsonLineChild;
const db = dbClientAs('validator', 'paper', undefined, { poolSize: 1 });
const ts = createVendorBlobStore(db);
beforeAll(async () => {
  driver = startDriver();
  const run = runRecord();
  expect(
    await driver.send({ cmd: 'connect', host: run.host, port: run.port, database: testDatabase('paper').name, role_base: 'validator', binding: 'paper', password_file: rolePasswordFile('validator', 'paper') }),
  ).toMatchObject({ ok: true });
});
afterAll(async () => {
  await driver.close();
  await db.close();
});

test('a Python put is read by TypeScript', async () => {
  const bytes = randomBytes(4096);
  const sha = createHash('sha256').update(bytes).digest('hex');
  expect(await driver.send({ cmd: 'blob_put', licence: 'IBKR', hex: bytes.toString('hex') })).toEqual({ ok: true, sha256: sha });
  expect(await ts.has('IBKR', sha)).toBe(true);
  const read = await ts.get('IBKR', sha);
  expect(read.status).toBe('PRESENT');
  if (read.status === 'PRESENT') expect(Buffer.from(read.bytes).equals(bytes)).toBe(true);
});

test('a TypeScript put is read by Python', async () => {
  const bytes = randomBytes(1024);
  const sha = await ts.put('IBKR', bytes);
  expect(await driver.send({ cmd: 'blob_has', licence: 'IBKR', sha256: sha })).toEqual({ ok: true, has: true });
  expect(await driver.send({ cmd: 'blob_get', licence: 'IBKR', sha256: sha })).toEqual({ ok: true, status: 'PRESENT', hex: bytes.toString('hex') });
});

test('an absent hash is BLOB_ABSENT in both', async () => {
  const sha = createHash('sha256').update(randomBytes(32)).digest('hex');
  expect(await ts.get('IBKR', sha)).toEqual({ status: BLOB_ABSENT });
  expect(await driver.send({ cmd: 'blob_get', licence: 'IBKR', sha256: sha })).toEqual({ ok: true, status: BLOB_ABSENT });
  expect(await driver.send({ cmd: 'blob_has', licence: 'IBKR', sha256: sha })).toEqual({ ok: true, has: false });
});
