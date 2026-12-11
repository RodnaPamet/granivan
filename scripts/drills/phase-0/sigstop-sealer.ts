// Drill: the worker's and the executor's sealers run as child processes and are stopped
// with SIGSTOP while the writer keeps appending (Step 0H-review, OD-86).
// Expected: readLedgerWritable, reading each process's own ledger_status row, returns
// UNWRITABLE once sealer_seen_at or oldest_unsealed_at passes its configured limit; readyz
// on the worker and the executor reports LEDGER_UNWRITABLE; after SIGCONT every
// acknowledged line seals exactly once.
//
// Two halves, because a Phase 0 main has no path that appends to its own spool:
//   A. The real 0e mains (worker-paper, executor-paper) on the real granivan_paper: the
//      sealer child of each (its one child process) is stopped with SIGSTOP; the drill
//      measures when the process's own row turns UNWRITABLE (SEALER_STALE) against
//      ledger.sealer_seen_limit_ms and when readyz turns 503 LEDGER_UNWRITABLE; SIGCONT
//      brings both back.
//   B. The same pieces the mains run (openSpool in this process, startSealerChild with the
//      real child-main.ts), as the worker and as the executor role, on a clone: the child
//      is stopped between passes while this process keeps appending 100 lines, each
//      acknowledged within 1 s; the own row turns UNWRITABLE after the limit; after SIGCONT
//      every acknowledged line seals exactly once.
// Usage: node --import tests/setup/network-guard.setup.ts scripts/drills/phase-0/sigstop-sealer.ts
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dbClientAs, dbClientOptionsAs, realDatabase, reserveConnections, testDatabase } from '../../../tests/helpers/db/harness.ts';
import { childrenOf, processConfig, readyz, spawnMain, terminate, withRunSecrets, type Spawned } from '../../../tests/helpers/process-harness.ts';
import { systemChain } from '../../../packages/ledger/src/chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../../../packages/ledger/src/record-types.ts';
import { startSealerChild, type SealerChildHandle } from '../../../packages/ledger/src/sealer/child-handle.ts';
import type { SealerEvent } from '../../../packages/ledger/src/sealer/sealer.ts';
import { openSpool } from '../../../packages/ledger/src/spool/writer.ts';
import { createLedgerWritableReader } from '../../../packages/ledger/src/status.ts';
import { CHILD_ENTRY, processName, synthetic, TEST_EXEC_ARGV, withConn } from '../../../packages/ledger/tests/lib/ledger-db.ts';
import { ms, now, runDrill, sleep, within, type DrillContext } from './lib/drill.ts';

const SEEN_LIMIT_MS = 2000;
const UNSEALED_LIMIT_MS = 60_000;
const PASS_MS = 200;
const LINES = 100;

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function realMain(ctx: DrillContext, kind: 'worker' | 'executor'): Promise<void> {
  const name = `${kind}-paper`;
  const db = realDatabase('paper');
  const out: Record<string, unknown> = { limitMs: SEEN_LIMIT_MS };
  ctx.data[`A ${name}`] = out;
  const config = processConfig(kind, 'paper', { 'ledger.sealer_seen_limit_ms': SEEN_LIMIT_MS, 'ledger.oldest_unsealed_limit_ms': UNSEALED_LIMIT_MS, 'ledger.pass_interval_ms': PASS_MS });
  const release = reserveConnections(1);
  const client = dbClientAs(kind, 'paper', db, { poolSize: 1 });
  const reader = createLedgerWritableReader({ db: client, processName: name, sealerSeenLimitMs: SEEN_LIMIT_MS, oldestUnsealedLimitMs: UNSEALED_LIMIT_MS });
  let s: Spawned | null = null;
  let sealerPid: number | null = null;
  try {
    await withRunSecrets(name, async () => {
      s = spawnMain(kind, name, config.file);
      const { port } = await s.started;
      ctx.check(`A ${name}: readyz 200 before the stop`, (await readyz(port, (x) => x.status === 200)).status === 200);
      const kids = childrenOf(s.child.pid as number);
      ctx.check(`A ${name}: the sealer runs as its one child process`, kids.length === 1, kids);
      sealerPid = kids[0] ?? null;
      if (sealerPid === null) return;
      ctx.check(`A ${name}: its own row reads WRITABLE before the stop`, (await reader.readLedgerWritable(systemChain)) === 'WRITABLE');
      process.kill(sealerPid, 'SIGSTOP');
      const stoppedAt = now();
      const turned = await within(async () => (await reader.readLedgerWritable(systemChain)) === 'UNWRITABLE', SEEN_LIMIT_MS + 8000, 50);
      const turnedMs = ms(stoppedAt);
      const reading = await reader.read(systemChain);
      out['msFromSigstopToUnwritable'] = turnedMs;
      out['reading'] = reading;
      ctx.check(`A ${name}: its own row reads UNWRITABLE (SEALER_STALE) once sealer_seen_at passes the limit`, turned && reading.reason === 'SEALER_STALE', reading);
      ctx.check(`A ${name}: not before the limit (from the last pass, at most one pass before the stop)`, turnedMs >= SEEN_LIMIT_MS - PASS_MS - 100, turnedMs);
      ctx.check(`A ${name}: within the limit plus two passes and a second`, turnedMs <= SEEN_LIMIT_MS + 2 * PASS_MS + 1000, turnedMs);
      const r = await readyz(port, (x) => x.status === 503, 10_000);
      const body = JSON.parse(r.body) as { failed?: string[]; checks?: { name: string; detail?: string }[] };
      out['readyzWhileStopped'] = { status: r.status, failed: body.failed, ledger: body.checks?.find((c) => c.name === 'ledger'), msFromSigstop: ms(stoppedAt) };
      ctx.check(`A ${name}: readyz reports LEDGER_UNWRITABLE`, r.status === 503 && (body.failed ?? []).includes('LEDGER_UNWRITABLE'), out['readyzWhileStopped']);
      process.kill(sealerPid, 'SIGCONT');
      const contAt = now();
      const back = await readyz(port, (x) => x.status === 200, 15_000);
      out['msFromSigcontToReady'] = ms(contAt);
      ctx.check(`A ${name}: after SIGCONT the row is WRITABLE and readyz 200`, back.status === 200 && (await reader.readLedgerWritable(systemChain)) === 'WRITABLE');
      const exit = await terminate(s);
      ctx.check(`A ${name}: SIGTERM exits 0`, exit.code === 0, exit);
      s = null;
    });
  } finally {
    if (sealerPid !== null && alive(sealerPid)) {
      try {
        process.kill(sealerPid, 'SIGCONT');
      } catch {
        // Gone.
      }
    }
    const left = s as Spawned | null;
    if (left !== null && left.child.exitCode === null) left.child.kill('SIGKILL');
    await client.close();
    release();
    config.remove();
  }
}

async function childSealer(ctx: DrillContext, role: 'worker' | 'executor'): Promise<void> {
  const db = testDatabase('paper');
  const name = processName();
  const out: Record<string, unknown> = { processName: name, role, limitMs: SEEN_LIMIT_MS };
  ctx.data[`B ${role}`] = out;
  const root = mkdtempSync(join(tmpdir(), 'drill-sigstop-'));
  const events: SealerEvent[] = [];
  let child: SealerChildHandle | null = null;
  const writer = await openSpool({ spoolRoot: root, binding: 'paper', database: db.name, processName: name, registry: LEDGER_RECORD_TYPES, onAccepted: () => child?.wake() });
  const releaseChild = reserveConnections(1);
  const readerDb = dbClientAs(role, 'paper', db, { poolSize: 1 });
  const reader = createLedgerWritableReader({ db: readerDb, processName: name, sealerSeenLimitMs: SEEN_LIMIT_MS, oldestUnsealedLimitMs: UNSEALED_LIMIT_MS });
  let stopped = false;
  try {
    child = await startSealerChild(
      {
        spoolRoot: root,
        binding: 'paper',
        database: db.name,
        processName: name,
        lockTimeoutMs: 2000,
        passIntervalMs: PASS_MS,
        chains: [],
        dbClient: dbClientOptionsAs(role, 'paper', db, { poolSize: 1, transactionTimeoutMs: 7000 }),
        childEntry: CHILD_ENTRY,
      },
      (e) => events.push(e),
      { execArgv: TEST_EXEC_ARGV },
    );
    const c = child;
    await writer.seal(synthetic(systemChain, `drill-sigstop warm ${name}`));
    ctx.check(`B ${role}: the child sealer seals`, await within(() => events.some((e) => e.type === 'sealer.sealed'), 10_000));
    ctx.check(`B ${role}: its own row reads WRITABLE`, (await reader.readLedgerWritable(systemChain)) === 'WRITABLE');
    const idle = events.filter((e) => e.type === 'sealer.idle').length;
    await within(() => events.filter((e) => e.type === 'sealer.idle').length > idle, 5000);
    process.kill(c.pid, 'SIGSTOP');
    stopped = true;
    const stoppedAt = now();
    const acked: string[] = [];
    let slowest = 0;
    let turnedAt: number | null = null;
    for (let i = 0; i < LINES; i++) {
      const t0 = now();
      acked.push((await writer.seal(synthetic(systemChain, `drill-sigstop ${name}`, i))).spoolId);
      slowest = Math.max(slowest, ms(t0));
      // Keep appending across the limit: one line every 40 ms, about 4 s in all.
      await sleep(40);
      if (turnedAt === null && i % 5 === 0 && (await reader.readLedgerWritable(systemChain)) === 'UNWRITABLE') turnedAt = ms(stoppedAt);
    }
    out['slowestAckMs'] = slowest;
    out['appendedWhileStopped'] = acked.length;
    ctx.check(`B ${role}: the writer kept acknowledging, each line within 1 s, while the sealer was stopped`, acked.length === LINES && slowest < 1000, slowest);
    const turned = turnedAt !== null || (await within(async () => (await reader.readLedgerWritable(systemChain)) === 'UNWRITABLE', SEEN_LIMIT_MS + 8000, 50));
    const turnedMs = turnedAt ?? ms(stoppedAt);
    const reading = await reader.read(systemChain);
    out['msFromSigstopToUnwritable'] = turnedMs;
    out['reading'] = reading;
    ctx.check(`B ${role}: its own row reads UNWRITABLE once the limit passes`, turned && reading.verdict === 'UNWRITABLE' && (reading.reason === 'SEALER_STALE' || reading.reason === 'UNSEALED_TOO_OLD'), reading);
    ctx.check(`B ${role}: not before the limit`, turnedMs >= SEEN_LIMIT_MS - 250, turnedMs);
    ctx.check(`B ${role}: within the limit plus 2 s (the 200 ms reader cadence included)`, turnedMs <= SEEN_LIMIT_MS + 2000 + 1000, turnedMs);
    process.kill(c.pid, 'SIGCONT');
    stopped = false;
    c.wake();
    const count = () =>
      withConn(role, 'paper', async (conn) => {
        const rows = await conn.query<{ spool_id: string; n: number }>('SELECT r.spool_id, count(*)::int AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1) GROUP BY r.spool_id', [acked]);
        return new Map(rows.map((r) => [r.spool_id, r.n]));
      }, db);
    const contAt = now();
    const all = await within(async () => (await count()).size === LINES, 30_000, 100);
    out['msFromSigcontToAllSealed'] = ms(contAt);
    const m = await count();
    ctx.check(`B ${role}: after SIGCONT every acknowledged line is sealed exactly once`, all && m.size === LINES && [...m.values()].every((n) => n === 1));
    ctx.check(`B ${role}: its own row reads WRITABLE again`, await within(async () => (await reader.readLedgerWritable(systemChain)) === 'WRITABLE', 10_000, 100));
    const exit = await c.stop();
    ctx.check(`B ${role}: the child stops cleanly`, exit.code === 0 && exit.haltCode === null, exit);
    child = null;
  } finally {
    if (child !== null) {
      if (stopped) process.kill(child.pid, 'SIGCONT');
      await child.stop().catch(() => undefined);
    }
    releaseChild();
    await writer.close();
    await readerDb.close();
  }
}

await runDrill(
  'sigstop-sealer',
  'UNWRITABLE on the own status row of that process once the staleness limit passes; readyz reports LEDGER_UNWRITABLE; after SIGCONT every acknowledged line seals exactly once',
  async (ctx) => {
    await realMain(ctx, 'worker');
    await realMain(ctx, 'executor');
    await childSealer(ctx, 'worker');
    await childSealer(ctx, 'executor');
  },
);
