// Spec 3.4 (OD-86): a sealer sealing only into an account chain keeps its system row
// fresh on every pass; after a restart a new sealer of the same name keeps the account
// row it owns fresh (read from ownedRows) with an empty spool; and a sealer restarted
// again and again with a backlog it cannot append keeps the account row's
// oldest_unsealed_at at its first value, so the row reads UNSEALED_TOO_OLD past the limit.
import { dbClientAs } from '../../../../tests/helpers/db/harness.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@granivan/core';
import { dbError } from '../../src/testing/fake-port.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { postgresSealerDbPort, type SealerDbPort } from '../../src/sealer/db-port.ts';
import { createSealer } from '../../src/sealer/sealer.ts';
import { openSpool } from '../../src/spool/writer.ts';
import { accountId, processName, seal, sealerRig, sleep, synthetic, testDb, until, verdict, withConn } from '../lib/ledger-db.ts';

jest.setTimeout(90_000);

const seenAt = (name: string, chain: string) =>
  withConn('worker', 'paper', async (c) => {
    const [r] = await c.query<{ t: string; oldest: string | null }>(
      'SELECT public.ledger_instant_text(s.sealer_seen_at) AS t, public.ledger_instant_text(s.oldest_unsealed_at) AS oldest FROM public.ledger_status s WHERE s.chain_id = $1 AND s.process_name = $2',
      [chain, name],
    );
    return r ?? null;
  });

test('sealing only into an account chain, the system row advances on every pass', async () => {
  const acct = await accountId('fixture-3');
  const db = dbClientAs('worker', 'paper');
  const rig = await sealerRig({ db, database: testDb('paper'), passIntervalMs: 100 });
  try {
    await rig.writer.seal(synthetic(acct, 'account only'));
    await until(() => rig.events.some((e) => e.type === 'sealer.sealed'), 10_000, 'sealed');
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push((await seenAt(rig.processName, 'system'))?.t ?? '');
      await sleep(250);
    }
    expect(new Set(seen).size).toBe(4);
  } finally {
    await rig.close();
    await db.close();
  }
});

test('a restarted sealer with chains [] and an empty spool keeps the account row it owns fresh past the limit', async () => {
  const acct = await accountId('fixture-4');
  const name = processName();
  const root = mkdtempSync(join(tmpdir(), 'ledger-system-row-'));
  const db = dbClientAs('worker', 'paper');
  try {
    const first = await sealerRig({ db, database: testDb('paper'), processName: name, root, passIntervalMs: 100 });
    await first.writer.seal(synthetic(acct, 'before the restart'));
    await until(() => first.events.some((e) => e.type === 'sealer.sealed'), 10_000, 'sealed');
    await first.close();
    const second = await sealerRig({ db, database: testDb('paper'), processName: name, root, passIntervalMs: 100, chains: [] });
    try {
      await sleep(1800);
      await withConn('worker', 'paper', async (c) => {
        expect(await verdict(c, acct, name, 1000, 60_000)).toEqual({ verdict: 'WRITABLE', reason: 'OK' });
      });
    } finally {
      await second.close();
    }
  } finally {
    await db.close();
  }
});

test('three restarts with a backlog that never appends keep oldest_unsealed_at at its first value; the row reads UNSEALED_TOO_OLD', async () => {
  const acct = await accountId('fixture-5');
  const name = processName();
  const root = mkdtempSync(join(tmpdir(), 'ledger-system-row-'));
  const db = dbClientAs('worker', 'paper');
  try {
    // One owner for the whole test: the spool keeps the unsealed line across the sealer restarts.
    const writer = await openSpool({ spoolRoot: root, binding: 'paper', database: testDb('paper').name, processName: name, registry: LEDGER_RECORD_TYPES });
    try {
      await writer.seal(synthetic(acct, 'never appended'));
      const real = postgresSealerDbPort(db, name, 1000);
      const failing: SealerDbPort = { ...real, appendAndRecord: async () => Promise.reject(dbError.lockTimeout()) };
      let first: string | null = null;
      for (let restart = 0; restart < 3; restart++) {
        const sealer = createSealer({
          spoolRoot: root,
          binding: 'paper',
          database: testDb('paper').name,
          processName: name,
          owner: writer.owner,
          db: failing,
          lockTimeoutMs: 1000,
          passIntervalMs: 50,
          chains: [],
          registry: LEDGER_RECORD_TYPES,
          clock: systemClock,
          events: () => undefined,
        });
        await sealer.start();
        await sleep(300);
        await sealer.stop();
        const row = await seenAt(name, acct);
        if (first === null) first = row?.oldest ?? null;
        expect([restart, row?.oldest]).toEqual([restart, first]);
      }
      expect(first).not.toBeNull();
      await withConn('worker', 'paper', async (c) => {
        expect(await verdict(c, acct, name, 60_000, 500)).toEqual({ verdict: 'UNWRITABLE', reason: 'LATEST_ATTEMPT_FAILED' });
        // The failure aside, the backlog's age alone also turns it: clear the failure and read again.
        // The SUCCESS names a seq the chain really holds (Step 0H-review): verify --all reads
        // every status row's last_sealed_seq against its chain, so a row ahead of the chain is
        // a break in this worker's clone.
        const sealed = await seal(db, synthetic(acct, 'a real record for the SUCCESS to name'));
        await c.query(
          "SELECT public.ledger_status_write($1, $2, 'SUCCESS', $3::bigint, NULL, (SELECT s.oldest_unsealed_at FROM public.ledger_status s WHERE s.chain_id = $1 AND s.process_name = $2))",
          [acct, name, sealed.seq.toString()],
        );
        expect(await verdict(c, acct, name, 60_000, 500)).toEqual({ verdict: 'UNWRITABLE', reason: 'UNSEALED_TOO_OLD' });
      });
    } finally {
      await writer.close();
    }
  } finally {
    await db.close();
  }
});
