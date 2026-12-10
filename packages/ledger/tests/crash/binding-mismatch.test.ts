// Spec 3.4 (G41): a paper line copied into the live sealer's directory halts it with
// LEDGER_SPOOL_BINDING_MISMATCH; the live chain gains nothing, the lines after it stay
// unsealed, the file is kept. A sealer configured live against a paper database refuses
// to start.
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import { prepareRecord } from '../../src/record.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { spoolFileName } from '../../src/spool/files.ts';
import { encodeSpoolLine } from '../../src/spool/line.ts';
import { maxSeq, processName, sealerRig, synthetic, testDb, until, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

const line = (name: string, binding: 'paper' | 'live', database: string, note: string) =>
  Buffer.from(
    encodeSpoolLine(prepareRecord(synthetic(systemChain, note), LEDGER_RECORD_TYPES), crypto.randomUUID(), { process: name, binding, database }).bytes,
  );

test('a paper line in the live directory halts the live sealer; nothing reaches the live chain; the file is kept', async () => {
  const live = testDb('live');
  const name = processName();
  const root = mkdtempSync(join(tmpdir(), 'ledger-binding-'));
  const dir = join(root, 'live', name);
  mkdirSync(join(root, 'live'), { mode: 0o700 });
  mkdirSync(dir, { mode: 0o700 });
  const planted = join(dir, spoolFileName(name, 1n));
  writeFileSync(planted, Buffer.concat([line(name, 'paper', testDb('paper').name, 'a paper record'), line(name, 'live', live.name, 'after it')]), { mode: 0o600 });
  const start = await withConn('worker', 'live', (c) => maxSeq(c, 'system'), live);
  const db = dbClientAs('worker', 'live', live);
  const rig = await sealerRig({ db, database: live, processName: name, root });
  try {
    await rig.writer.seal(synthetic(systemChain, 'in the active file'));
    await until(() => rig.sealer.state === 'HALTED', 10_000, 'HALTED');
    expect(rig.sealer.haltCode).toBe('LEDGER_SPOOL_BINDING_MISMATCH');
    expect(await withConn('worker', 'live', (c) => maxSeq(c, 'system'), live)).toBe(start);
    expect(readdirSync(dir)).toContain(spoolFileName(name, 1n));
  } finally {
    await rig.close();
    await db.close();
  }
});

test('a sealer configured live against a paper database refuses to start', async () => {
  const paperClient = dbClientAs('worker', 'paper');
  const live = testDb('live');
  const root = mkdtempSync(join(tmpdir(), 'ledger-binding-'));
  try {
    await expect(sealerRig({ db: paperClient, database: live, root })).rejects.toThrow(/^LEDGER_SPOOL_BINDING_MISMATCH/);
  } finally {
    await paperClient.close();
  }
});
