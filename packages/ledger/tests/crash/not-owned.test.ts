// Spec 3.4 (Step 0d item 4): one directory belongs to one process. A symlink, a file named
// for another process, and a file whose lines name another process each halt the sealer
// with LEDGER_SPOOL_NOT_OWNED; a sealer whose owner lock is missing refuses to start.
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@granivan/core';
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import { prepareRecord } from '../../src/record.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { postgresSealerDbPort } from '../../src/sealer/db-port.ts';
import { createSealer } from '../../src/sealer/sealer.ts';
import { spoolFileName } from '../../src/spool/files.ts';
import { encodeSpoolLine } from '../../src/spool/line.ts';
import { openSpool } from '../../src/spool/writer.ts';
import { processName, sealerRig, synthetic, testDb, until } from '../lib/ledger-db.ts';

jest.setTimeout(60_000);

type Plant = (dir: string, name: string) => void;

const plants: [string, Plant][] = [
  ['a symlink', (dir, name) => symlinkSync('/etc/hostname', join(dir, spoolFileName(name, 0n)))],
  ['a file named for another process', (dir) => writeFileSync(join(dir, spoolFileName('executor-paper', 1n)), '', { mode: 0o600 })],
  [
    'a file whose lines name another process',
    (dir, name) =>
      writeFileSync(
        join(dir, spoolFileName(name, 0n)),
        encodeSpoolLine(prepareRecord(synthetic(systemChain, 'not mine'), LEDGER_RECORD_TYPES), crypto.randomUUID(), {
          process: 'executor-paper',
          binding: 'paper',
          database: testDb('paper').name,
        }).bytes,
        { mode: 0o600 },
      ),
  ],
];

test.each(plants)('%s halts the sealer with LEDGER_SPOOL_NOT_OWNED', async (_n, plant) => {
  const db = dbClientAs('worker', 'paper');
  const rig = await sealerRig({ db, database: testDb('paper'), start: false });
  try {
    plant(join(rig.root, 'paper', rig.processName), rig.processName);
    await rig.sealer.start();
    await until(() => rig.sealer.state === 'HALTED', 10_000, 'HALTED');
    expect(rig.sealer.haltCode).toBe('LEDGER_SPOOL_NOT_OWNED');
  } finally {
    await rig.close();
    await db.close();
  }
});

test('a sealer whose owner lock is missing refuses to start', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-not-owned-'));
  const name = processName();
  const w = await openSpool({ spoolRoot: root, binding: 'paper', database: testDb('paper').name, processName: name, registry: LEDGER_RECORD_TYPES });
  const owner = w.owner;
  await w.close(); // the owner lock is gone
  const db = dbClientAs('worker', 'paper');
  try {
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
    });
    await expect(sealer.start()).rejects.toThrow(/^LEDGER_SPOOL_NOT_OWNED/);
  } finally {
    await db.close();
  }
});
