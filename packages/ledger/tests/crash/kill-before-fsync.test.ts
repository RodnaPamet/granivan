// Spec 3.4 (Step 0d hardening: no ack before fsync): a child writer SIGKILLs itself after a
// line's write and before its fsync. That line is never in the acknowledged set; a fresh
// owner and sealer then seal every acknowledged line exactly once; the unacknowledged
// line is sealed once or absent (recorded which). Five iterations (0H runs 20+).
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processName, sealerRig, testDb, until, withConn } from '../lib/ledger-db.ts';
import { runWriterChild } from './lib.ts';

jest.setTimeout(120_000);

test('5 iterations: the killed line is never acknowledged, and every acknowledged line seals exactly once', async () => {
  const outcomes: string[] = [];
  for (let iteration = 0; iteration < 5; iteration++) {
    const root = mkdtempSync(join(tmpdir(), 'ledger-kill-fsync-'));
    const name = processName();
    const killOnWrite = 2 + iteration;
    const run = await runWriterChild({
      root,
      binding: 'paper',
      database: testDb('paper').name,
      processName: name,
      chainId: 'system',
      tag: name,
      count: 10,
      killOnWrite,
      killAfterAcks: null,
    });
    expect([run.signal, run.aboutToKill]).toEqual(['SIGKILL', true]);
    expect(run.acked).toHaveLength(killOnWrite - 1);

    const db = dbClientAs('worker', 'paper');
    const rig = await sealerRig({ db, database: testDb('paper'), processName: name, root });
    try {
      // The dead child's last file is closed (a higher one exists now); the sealer reads it.
      await until(() => rig.events.filter((e) => e.type === 'sealer.sealed').length >= run.acked.length, 15_000, 'acked lines sealed');
      await until(() => rig.events.some((e) => e.type === 'sealer.idle'), 5000, 'a pass ended');
    } finally {
      await rig.close();
      await db.close();
    }
    await withConn('worker', 'paper', async (c) => {
      const rows = await c.query<{ spool_id: string; n: number; idx: number }>(
        `SELECT r.spool_id, count(*)::int AS n, min((r.payload::json ->> 'n')::int) AS idx
           FROM public.ledger_record r WHERE r.payload LIKE $1 GROUP BY r.spool_id`,
        [`%"note":"crash ${name}"%`],
      );
      for (const r of rows) expect([r.spool_id, r.n]).toEqual([r.spool_id, 1]);
      const sealed = new Set(rows.map((r) => r.spool_id));
      for (const id of run.acked) expect([id, sealed.has(id)]).toEqual([id, true]);
      const unacked = rows.filter((r) => !run.acked.includes(r.spool_id));
      // Only the killed line can be unacknowledged; its bytes were written, so it may seal (D1).
      expect(unacked.length).toBeLessThanOrEqual(1);
      if (unacked[0] !== undefined) expect(unacked[0].idx).toBe(killOnWrite - 1);
      outcomes.push(unacked.length === 0 ? 'absent' : 'sealed once');
    });
  }
  // Recorded, not asserted: whether the written-but-unsynced line survived depends on the page cache.
  process.stdout.write(`kill-before-fsync outcomes: ${outcomes.join(', ')}\n`);
  expect(outcomes).toHaveLength(5);
});
