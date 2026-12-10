// Spec 3.4 (Step 0d hardening: replaying the spool twice adds no record): a child acks N
// lines and is SIGKILLed before any sealer ran; a restarted owner and sealer seal each
// acknowledged spool_id exactly once, and the chain verifies. Also a child sealer killed
// inside appendAndRecord, after ledger_append and before the commit: the next sealer seals
// that line exactly once.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dbClientAs, dbClientOptionsAs, reserveConnections } from '../../../../tests/helpers/db/harness.ts';
import { startSealerChild } from '../../src/sealer/child-handle.ts';
import { openSpool } from '../../src/spool/writer.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { processName, sealerRig, synthetic, TEST_EXEC_ARGV, testDb, until, withConn } from '../lib/ledger-db.ts';
import { KILLED_IN_APPEND_CHILD, runWriterChild } from './lib.ts';

jest.setTimeout(120_000);

async function countsByTag(tag: string): Promise<Map<string, number>> {
  return withConn('worker', 'paper', async (c) => {
    const rows = await c.query<{ spool_id: string; n: number }>(
      'SELECT r.spool_id, count(*)::int AS n FROM public.ledger_record r WHERE r.payload LIKE $1 GROUP BY r.spool_id',
      [`%${tag}%`],
    );
    return new Map(rows.map((r) => [r.spool_id, r.n]));
  });
}

test('5 iterations: acked lines of a killed writer seal exactly once after a restart, and the chain verifies', async () => {
  for (let iteration = 0; iteration < 5; iteration++) {
    const root = mkdtempSync(join(tmpdir(), 'ledger-kill-seal-'));
    const name = processName();
    const run = await runWriterChild({
      root,
      binding: 'paper',
      database: testDb('paper').name,
      processName: name,
      chainId: 'system',
      tag: name,
      count: 8,
      killOnWrite: null,
      killAfterAcks: 4 + iteration,
    });
    expect([run.signal, run.acked.length]).toEqual(['SIGKILL', 4 + iteration]);
    const db = dbClientAs('worker', 'paper');
    try {
      for (let restart = 0; restart < 2; restart++) {
        // Two restarts: the second replays nothing new (a fully sealed file is deleted; ids are unique).
        const rig = await sealerRig({ db, database: testDb('paper'), processName: name, root });
        try {
          await until(async () => (await countsByTag(name)).size === run.acked.length, 15_000, 'acked lines sealed');
          await until(() => rig.events.some((e) => e.type === 'sealer.idle'), 5000, 'a pass ended');
        } finally {
          await rig.close();
        }
      }
      const counts = await countsByTag(name);
      for (const id of run.acked) expect([id, counts.get(id)]).toEqual([id, 1]);
      expect(counts.size).toBe(run.acked.length);
      expect((await verifyChain(postgresChainSource(db), 'system')).ok).toBe(true);
    } finally {
      await db.close();
    }
  }
});

test('a child sealer killed inside appendAndRecord before the commit: the next sealer seals the line exactly once', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-kill-append-'));
  const name = processName();
  const writer = await openSpool({ spoolRoot: root, binding: 'paper', database: testDb('paper').name, processName: name, registry: LEDGER_RECORD_TYPES });
  const release = reserveConnections(1);
  let accepted;
  try {
    accepted = await writer.seal(synthetic('system', `killed-in-append ${name}`));
    const child = await startSealerChild(
      {
        spoolRoot: root,
        binding: 'paper',
        database: testDb('paper').name,
        processName: name,
        lockTimeoutMs: 2000,
        passIntervalMs: 50,
        chains: [],
        dbClient: dbClientOptionsAs('worker', 'paper', testDb('paper'), { poolSize: 1, transactionTimeoutMs: 6000 }),
        childEntry: KILLED_IN_APPEND_CHILD,
      },
      () => undefined,
      { execArgv: TEST_EXEC_ARGV },
    );
    const exit = await child.exited;
    expect(exit.signal).toBe('SIGKILL');
  } finally {
    release();
  }
  expect((await countsByTag(`killed-in-append ${name}`)).size).toBe(0);
  await writer.close();
  const db = dbClientAs('worker', 'paper');
  try {
    const rig = await sealerRig({ db, database: testDb('paper'), processName: name, root });
    try {
      await until(async () => (await countsByTag(`killed-in-append ${name}`)).size === 1, 15_000, 'sealed once');
    } finally {
      await rig.close();
    }
    expect([...(await countsByTag(`killed-in-append ${name}`)).entries()]).toEqual([[accepted.spoolId, 1]]);
  } finally {
    await db.close();
  }
});
