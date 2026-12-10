// Spec 2.4.7 and 3.4: a closed file holding a line ledger_append refuses (an unknown
// chain) is kept whole; a fully sealed closed file is unlinked, then its directory fsynced.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { systemClock } from '@granivan/core';
import { recordingFs } from '../../src/testing/recording-fs.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { postgresSealerDbPort } from '../../src/sealer/db-port.ts';
import { createSealer } from '../../src/sealer/sealer.ts';
import { openSpool } from '../../src/spool/writer.ts';
import { processName, sealerRig, synthetic, testDb, until } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

test('a closed file with one refused line is kept whole', async () => {
  const db = dbClientAs('worker', 'paper');
  const rig = await sealerRig({ db, database: testDb('paper') });
  const dir = join(rig.root, 'paper', rig.processName);
  try {
    await rig.writer.seal(synthetic('00000000-0000-4000-8000-00000000beef', 'an unknown chain'));
    await until(() => rig.sealer.state === 'HALTED', 10_000, 'HALTED');
    expect(rig.sealer.haltCode).toBe('LEDGER_CHAIN_UNKNOWN');
    const files = readdirSync(dir).filter((n) => n.endsWith('.jsonl'));
    expect(files).toHaveLength(1);
    expect(readFileSync(join(dir, files[0] as string), 'utf8')).toMatch(/an unknown chain/);
  } finally {
    await rig.close();
    await db.close();
  }
  // The owner is gone now, so the file is closed; it still is not deleted.
  expect(readdirSync(dir).filter((n) => n.endsWith('.jsonl'))).toHaveLength(1);
});

test('a fully sealed closed file is unlinked, and the directory fsync follows the unlink', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-delete-'));
  const name = processName();
  const db = dbClientAs('worker', 'paper');
  const fs = recordingFs();
  const writer = await openSpool({ spoolRoot: root, binding: 'paper', database: testDb('paper').name, processName: name, registry: LEDGER_RECORD_TYPES });
  await writer.seal(synthetic('system', 'to be deleted'));
  const owner = writer.owner;
  const sealer = createSealer({
    spoolRoot: root,
    binding: 'paper',
    database: testDb('paper').name,
    processName: name,
    owner,
    db: postgresSealerDbPort(db, name, 1000),
    lockTimeoutMs: 1000,
    passIntervalMs: 50,
    chains: [],
    registry: LEDGER_RECORD_TYPES,
    clock: systemClock,
    events: () => undefined,
    fs,
  });
  try {
    await sealer.start();
    await writer.close(); // the owner lock goes: its only file is now closed and fully sealed
    const unlinkThenSync = () => {
      const u = fs.calls.findIndex((c) => c.startsWith(`unlink ${name}.`));
      return u >= 0 && fs.calls.slice(u + 1).some((c) => c.startsWith('fsyncdir'));
    };
    await until(unlinkThenSync, 10_000, 'unlink, then the directory fsync');
    expect(readdirSync(join(root, 'paper', name)).filter((n) => n.endsWith('.jsonl'))).toEqual([]);
  } finally {
    await sealer.stop();
    await db.close();
  }
});
