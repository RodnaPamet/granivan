// X6 (Step 0d2, spec 3.3; G41): a spool line of the other binding halts the sealer whichever
// language wrote it. A TS-encoded live line in a Python owner's paper spool halts the Python
// child sealer with LEDGER_SPOOL_BINDING_MISMATCH; a Python-encoded live line (the driver's
// encode_line) in a TS owner's paper spool halts the TS sealer the same way. Neither reaches
// the chain: the record after it in the same spool stays unsealed.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dbClientAs, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import { prepareRecord } from '../../src/record.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { spoolFileName } from '../../src/spool/files.ts';
import { encodeSpoolLine } from '../../src/spool/line.ts';
import { sealerRig, synthetic, until, withConn } from '../lib/ledger-db.ts';
import { procName, startPyOwner, synthetic as pySynthetic } from './py-owner.ts';

jest.setTimeout(60_000);

const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

/** A paper spool directory for `name`, made the way the writers make it, with `bytes` planted as file 1. */
function plant(name: string, bytes: Buffer): { root: string; dir: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'xl-binding-'));
  roots.push(root);
  const dir = path.join(root, 'paper', name);
  mkdirSync(path.join(root, 'paper'), { mode: 0o700 });
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(path.join(dir, spoolFileName(name, 1n)), bytes, { mode: 0o600 });
  return { root, dir };
}

const sealedCount = (ids: readonly string[]) =>
  withConn('worker', 'paper', async (c) => (await c.query<{ n: string }>('SELECT count(*)::text AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1::text[])', [ids]))[0]?.n);

test('a TS-written live line halts the Python sealer with LEDGER_SPOOL_BINDING_MISMATCH', async () => {
  const name = procName('xl-py');
  const spoolId = crypto.randomUUID();
  const live = encodeSpoolLine(prepareRecord(synthetic(systemChain, 'a live line from TS'), LEDGER_RECORD_TYPES), spoolId, {
    process: name,
    binding: 'live',
    database: testDatabase('live').name,
  });
  const { root, dir } = plant(name, Buffer.from(live.bytes));
  const py = await startPyOwner({ root, processName: name, open: false });
  try {
    const opened = await py.driver.send({ cmd: 'spool_open', spool_root: root, binding: 'paper', database: testDatabase('paper').name, process_name: name });
    expect(opened).toMatchObject({ ok: true });
    await py.startSealer();
    const after = await py.seal(['after the live line']);
    let halted: Record<string, unknown> | undefined;
    await until(
      async () => {
        halted = (await py.events()).find((e) => e['type'] === 'sealer.halted');
        return halted !== undefined;
      },
      10_000,
      'the Python sealer halted',
    );
    expect(halted?.['code']).toBe('LEDGER_SPOOL_BINDING_MISMATCH');
    expect(await sealedCount([spoolId, ...after])).toBe('0');
    expect(readdirSync(dir)).toContain(spoolFileName(name, 1n));
  } finally {
    await py.close();
  }
});

test('a Python-written live line halts the TS sealer with LEDGER_SPOOL_BINDING_MISMATCH', async () => {
  const name = procName('xl-ts');
  const driver = (await startPyOwner({ root: tmpdir(), processName: name, open: false })).driver;
  let line: string;
  try {
    const r = await driver.send({ cmd: 'encode_line', record: pySynthetic('a live line from Python'), process: name, binding: 'live', database: testDatabase('live').name });
    expect(r).toMatchObject({ ok: true });
    line = r['line'] as string;
  } finally {
    await driver.close();
  }
  const spoolId = (JSON.parse(line) as { spool_id: string }).spool_id;
  const { root, dir } = plant(name, Buffer.from(line, 'utf8'));
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  const rig = await sealerRig({ db, database: testDatabase('paper'), processName: name, root });
  try {
    const after = await rig.writer.seal(synthetic(systemChain, 'after the live line'));
    await until(() => rig.sealer.state === 'HALTED', 10_000, 'the TS sealer halted');
    expect(rig.sealer.haltCode).toBe('LEDGER_SPOOL_BINDING_MISMATCH');
    expect(await sealedCount([spoolId, after.spoolId])).toBe('0');
    expect(readdirSync(dir)).toContain(spoolFileName(name, 1n));
  } finally {
    await rig.close();
    await db.close();
  }
});
