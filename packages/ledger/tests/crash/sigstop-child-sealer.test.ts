// Spec 3.4 (OD-86, Step 0d hardening): a sealer run as a child process and stopped with
// SIGSTOP between passes (no transaction open, no chain lock held) leaves the writer in its
// parent acknowledging lines, each within 1 s; the parent's own row turns UNWRITABLE after
// sealerSeenLimitMs and before limit + 2 s, while a second process's in-process sealer on
// the same chain stays WRITABLE; after SIGCONT every acknowledged line seals once, and
// stop() exits 0. The parent's reader runs here; the child is the real child-main.ts.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@granivan/core';
import { dbClientAs, dbClientOptionsAs, reserveConnections } from '../../../../tests/helpers/db/harness.ts';
import { startSealerChild } from '../../src/sealer/child-handle.ts';
import type { SealerEvent } from '../../src/sealer/sealer.ts';
import { openSpool } from '../../src/spool/writer.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { createLedgerWritableReader } from '../../src/status.ts';
import { CHILD_ENTRY, processName, sealerRig, sleep, synthetic, TEST_EXEC_ARGV, testDb, until, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(120_000);

const LIMIT_MS = 1500;
const ms = (ns: bigint) => Number(ns / 1_000_000n);

test('SIGSTOP on the child sealer: the parent keeps acknowledging; its row goes UNWRITABLE, the other process stays WRITABLE; SIGCONT seals all', async () => {
  const db = testDb('paper');
  const root = mkdtempSync(join(tmpdir(), 'ledger-sigstop-'));
  const name = processName();
  const childEvents: SealerEvent[] = [];
  let childRef: Awaited<ReturnType<typeof startSealerChild>> | null = null;
  const writer = await openSpool({
    spoolRoot: root,
    binding: 'paper',
    database: db.name,
    processName: name,
    registry: LEDGER_RECORD_TYPES,
    onAccepted: () => childRef?.wake(),
  });
  const releaseChild = reserveConnections(1);
  const readerDb = dbClientAs('worker', 'paper', db, { poolSize: 1 });
  const otherDb = dbClientAs('validator', 'paper', db, { poolSize: 1 });
  const other = await sealerRig({ db: otherDb, database: db, passIntervalMs: 200 });
  try {
    const child = await startSealerChild(
      {
        spoolRoot: root,
        binding: 'paper',
        database: db.name,
        processName: name,
        lockTimeoutMs: 2000,
        passIntervalMs: 200,
        chains: [],
        dbClient: dbClientOptionsAs('worker', 'paper', db, { poolSize: 1, transactionTimeoutMs: 6000 }),
        childEntry: CHILD_ENTRY,
      },
      (e) => childEvents.push(e),
      { execArgv: TEST_EXEC_ARGV },
    );
    childRef = child;
    await writer.seal(synthetic('system', `sigstop warm ${name}`));
    await other.writer.seal(synthetic('system', `sigstop other ${name}`));
    await until(() => childEvents.some((e) => e.type === 'sealer.sealed'), 10_000, 'the child sealed');
    const reader = createLedgerWritableReader({ db: readerDb, processName: name, sealerSeenLimitMs: LIMIT_MS, oldestUnsealedLimitMs: 60_000 });
    const otherReader = createLedgerWritableReader({ db: otherDb, processName: other.processName, sealerSeenLimitMs: LIMIT_MS, oldestUnsealedLimitMs: 60_000 });
    expect(await reader.readLedgerWritable('system' as never)).toBe('WRITABLE');

    // Stop it between passes: after an idle event, no transaction is open.
    const idleBefore = childEvents.filter((e) => e.type === 'sealer.idle').length;
    await until(() => childEvents.filter((e) => e.type === 'sealer.idle').length > idleBefore, 5000, 'an idle child');
    process.kill(child.pid, 'SIGSTOP');
    const stoppedAt = systemClock.monotonicNs();

    const acked: string[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = systemClock.monotonicNs();
      acked.push((await writer.seal(synthetic('system', `sigstop ${name}`, i))).spoolId);
      expect(ms(systemClock.monotonicNs() - t0)).toBeLessThan(1000);
    }

    await until(async () => (await reader.readLedgerWritable('system' as never)) === 'UNWRITABLE', LIMIT_MS + 4000, 'UNWRITABLE');
    const turned = ms(systemClock.monotonicNs() - stoppedAt);
    expect(turned).toBeGreaterThanOrEqual(LIMIT_MS - 250);
    expect(turned).toBeLessThan(LIMIT_MS + 2000 + 1000);
    expect(await reader.read('system' as never)).toEqual({ verdict: 'UNWRITABLE', reason: 'SEALER_STALE' });
    expect(await otherReader.readLedgerWritable('system' as never)).toBe('WRITABLE');

    process.kill(child.pid, 'SIGCONT');
    child.wake();
    await withConn(
      'worker',
      'paper',
      async (c) => {
        await until(async () => {
          const [r] = await c.query<{ n: number }>('SELECT count(*)::int AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1)', [acked]);
          return r?.n === 100;
        }, 20_000, 'every acknowledged line sealed');
        const [dups] = await c.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM (SELECT r.spool_id FROM public.ledger_record r WHERE r.spool_id = ANY($1) GROUP BY r.spool_id HAVING count(*) > 1) d',
          [acked],
        );
        expect(dups?.n).toBe(0);
      },
      db,
    );
    await sleep(50);
    const exit = await child.stop();
    expect([exit.code, exit.haltCode]).toEqual([0, null]);
  } finally {
    if (childRef !== null) {
      try {
        process.kill(childRef.pid, 'SIGCONT');
      } catch {
        // Already gone.
      }
      await childRef.stop().catch(() => undefined);
    }
    releaseChild();
    await other.close();
    await writer.close();
    await readerDb.close();
    await otherDb.close();
  }
});
