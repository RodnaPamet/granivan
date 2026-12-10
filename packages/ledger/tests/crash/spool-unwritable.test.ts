// Spec 2.4.4 and 3.4 (G25): an injected ENOSPC refuses the seal with
// LEDGER_SPOOL_UNWRITABLE and acknowledges nothing; the process's own system row reads
// UNWRITABLE/LATEST_ATTEMPT_FAILED with failure_code LEDGER_SPOOL_UNWRITABLE within one
// pass, for an in-process sealer and for a child sealer; after the file system recovers
// and a seal is acknowledged, the row reads WRITABLE, and nothing acknowledged was lost.
// (The real tmpfs disk-full drill is 0H.)
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dbClientAs, dbClientOptionsAs, reserveConnections } from '../../../../tests/helpers/db/harness.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { startSealerChild, type SealerChildHandle } from '../../src/sealer/child-handle.ts';
import { createSealer, type Sealer } from '../../src/sealer/sealer.ts';
import { postgresSealerDbPort } from '../../src/sealer/db-port.ts';
import { openSpool } from '../../src/spool/writer.ts';
import { ioError, recordingFs } from '../../src/testing/recording-fs.ts';
import { systemClock } from '@granivan/core';
import { CHILD_ENTRY, processName, synthetic, TEST_EXEC_ARGV, testDb, until, verdict, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(90_000);

async function rowOf(name: string): Promise<{ verdict: string; reason: string; code: string | null }> {
  return withConn('worker', 'paper', async (c) => {
    const v = await verdict(c, 'system', name);
    const [r] = await c.query<{ failure_code: string | null }>("SELECT s.failure_code FROM public.ledger_status s WHERE s.chain_id = 'system' AND s.process_name = $1", [name]);
    return { ...v, code: r?.failure_code ?? null };
  });
}

test.each(['in-process', 'child'] as const)('%s sealer: ENOSPC turns the own system row UNWRITABLE; recovery turns it WRITABLE', async (mode) => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-unwritable-'));
  const name = processName();
  const fs = recordingFs();
  let inProcess: Sealer | null = null;
  let child: SealerChildHandle | null = null;
  const release = mode === 'child' ? reserveConnections(1) : () => undefined;
  const db = mode === 'in-process' ? dbClientAs('worker', 'paper') : null;
  const writer = await openSpool({
    spoolRoot: root,
    binding: 'paper',
    database: testDb('paper').name,
    processName: name,
    registry: LEDGER_RECORD_TYPES,
    fs,
    onAccepted: () => (inProcess ?? child)?.wake(),
    onSpoolHealth: (h) => (inProcess ?? child)?.reportSpoolHealth(h),
  });
  try {
    if (db !== null) {
      inProcess = createSealer({
        spoolRoot: root,
        binding: 'paper',
        database: testDb('paper').name,
        processName: name,
        owner: writer.owner,
        db: postgresSealerDbPort(db, name, 2000),
        lockTimeoutMs: 2000,
        passIntervalMs: 100,
        chains: [],
        registry: LEDGER_RECORD_TYPES,
        clock: systemClock,
        events: () => undefined,
      });
      await inProcess.start();
    } else {
      child = await startSealerChild(
        {
          spoolRoot: root,
          binding: 'paper',
          database: testDb('paper').name,
          processName: name,
          lockTimeoutMs: 2000,
          passIntervalMs: 100,
          chains: [],
          dbClient: dbClientOptionsAs('worker', 'paper', testDb('paper'), { poolSize: 1, transactionTimeoutMs: 6000 }),
          childEntry: CHILD_ENTRY,
        },
        () => undefined,
        { execArgv: TEST_EXEC_ARGV },
      );
    }
    const before = (await writer.seal(synthetic('system', `unwritable ${name} before`))).spoolId;
    fs.hooks.beforeWrite = () => {
      throw ioError('ENOSPC');
    };
    await expect(writer.seal(synthetic('system', `unwritable ${name} refused`))).rejects.toThrow(/^LEDGER_SPOOL_UNWRITABLE/);
    await until(async () => {
      const r = await rowOf(name);
      return r.verdict === 'UNWRITABLE' && r.code === 'LEDGER_SPOOL_UNWRITABLE';
    }, 5000, 'UNWRITABLE within a pass');
    expect((await rowOf(name)).reason).toBe('LATEST_ATTEMPT_FAILED');
    fs.hooks = {};
    const after = (await writer.seal(synthetic('system', `unwritable ${name} after`))).spoolId;
    await until(async () => (await rowOf(name)).verdict === 'WRITABLE', 10_000, 'WRITABLE again');
    await withConn('worker', 'paper', async (c) => {
      await until(async () => {
        const [r] = await c.query<{ n: number }>('SELECT count(*)::int AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1)', [[before, after]]);
        return r?.n === 2;
      }, 10_000, 'both acknowledged lines sealed');
    });
  } finally {
    await inProcess?.stop();
    await child?.stop();
    release();
    await writer.close();
    await db?.close();
  }
});
