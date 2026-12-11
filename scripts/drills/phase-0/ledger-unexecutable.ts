// Drill: ledger_append made unexecutable while the worker and the executor each have
// records spooled for the "system" chain (Step 0H-review, OD-86, G25).
// Expected: the failed seal attempt turns each process's own ledger_status row on that
// chain UNWRITABLE, so readLedgerWritable returns UNWRITABLE within one seal attempt; readyz
// on the worker and the executor reports LEDGER_UNWRITABLE; spooled records seal once
// EXECUTE is restored.
//
// Against the real 0e processes (apps/worker/src/main.ts, services/executor/src/main.ts)
// on the real granivan_paper of the harness cluster, with /run/secrets written by
// tests/helpers/process-harness.ts. A Phase 0 main has no path that appends to its own
// spool, so the records are spooled the way a crashed or stopped process leaves them: the
// drill opens the process's spool as that process, seals K lines and closes it, then starts
// the main, whose sealer child finds them. Per process:
//   1. start the main once: readyz 200, its own row WRITABLE (the row exists before);
//   2. stop it; spool K lines as it; revoke EXECUTE on ledger_append from its group role
//      (as the paper migrator, the owner; packages/ledger/tests/lib/append-grant.ts);
//   3. start it: its own row turns UNWRITABLE (LATEST_ATTEMPT_FAILED, DB_42501) with no
//      successful attempt in between, readyz 503 LEDGER_UNWRITABLE, nothing sealed;
//   4. restore EXECUTE: the K lines seal exactly once, the row is WRITABLE, readyz 200.
// The grant is restored in a finally, whatever happens.
// Usage: node --import tests/setup/network-guard.setup.ts scripts/drills/phase-0/ledger-unexecutable.ts
import { dirname, join } from 'node:path';
import { dbClientAs, realDatabase, reserveConnections } from '../../../tests/helpers/db/harness.ts';
import { processConfig, readyz, spawnMain, terminate, withRunSecrets, type Spawned } from '../../../tests/helpers/process-harness.ts';
import { systemChain } from '../../../packages/ledger/src/chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../../../packages/ledger/src/record-types.ts';
import { openSpool } from '../../../packages/ledger/src/spool/writer.ts';
import { createLedgerWritableReader } from '../../../packages/ledger/src/status.ts';
import { grantAppend, revokeAppend } from '../../../packages/ledger/tests/lib/append-grant.ts';
import { synthetic, withConn } from '../../../packages/ledger/tests/lib/ledger-db.ts';
import { ms, now, ownerConnection, runDrill, within, type DrillContext } from './lib/drill.ts';

const K = 5;
const SEEN_LIMIT_MS = 5000;
const UNSEALED_LIMIT_MS = 60_000;
const PASS_MS = 200;

type Row = {
  last_attempt: string | null;
  failure_code: string | null;
  last_sealed_seq: string | null;
};

async function drillProcess(ctx: DrillContext, kind: 'worker' | 'executor'): Promise<void> {
  const name = `${kind}-paper`;
  const db = realDatabase('paper');
  const tag = `drill-unexecutable ${name} ${String(ctx.rng.int(0, 1e9))}`;
  const config = processConfig(kind, 'paper', { 'ledger.sealer_seen_limit_ms': SEEN_LIMIT_MS, 'ledger.oldest_unsealed_limit_ms': UNSEALED_LIMIT_MS, 'ledger.pass_interval_ms': PASS_MS });
  const spoolRoot = join(dirname(config.file), 'spool');
  const release = reserveConnections(1);
  const client = dbClientAs(kind, 'paper', db, { poolSize: 1 });
  const reader = createLedgerWritableReader({ db: client, processName: name, sealerSeenLimitMs: SEEN_LIMIT_MS, oldestUnsealedLimitMs: UNSEALED_LIMIT_MS });
  const row = () =>
    withConn(kind, 'paper', async (c) => {
      const [r] = await c.query<Row>("SELECT s.last_attempt, s.failure_code, s.last_sealed_seq::text AS last_sealed_seq FROM public.ledger_status s WHERE s.chain_id = 'system' AND s.process_name = $1", [name]);
      return r ?? null;
    }, db);
  const sealedCounts = (ids: readonly string[]) =>
    withConn(kind, 'paper', async (c) => {
      const rows = await c.query<{ spool_id: string; n: number }>('SELECT r.spool_id, count(*)::int AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1) GROUP BY r.spool_id', [ids]);
      return new Map(rows.map((r) => [r.spool_id, r.n]));
    }, db);
  const out: Record<string, unknown> = {};
  ctx.data[name] = out;
  let s: Spawned | null = null;
  try {
    await withRunSecrets(name, async () => {
      // 1. A first start: the process's own row exists and reads WRITABLE.
      s = spawnMain(kind, name, config.file);
      const first = await s.started;
      const r1 = await readyz(first.port, (x) => x.status === 200);
      ctx.check(`${name}: readyz 200 before the drill`, r1.status === 200, r1);
      ctx.check(`${name}: its own system row reads WRITABLE before the drill`, (await reader.readLedgerWritable(systemChain)) === 'WRITABLE');
      ctx.check(`${name}: the first start stops cleanly`, (await terminate(s)).code === 0);
      s = null;

      // 2. Spool K lines as the process, then take EXECUTE away.
      const writer = await openSpool({ spoolRoot, binding: 'paper', database: db.name, processName: name, registry: LEDGER_RECORD_TYPES });
      const spooled: string[] = [];
      try {
        for (let i = 0; i < K; i++) spooled.push((await writer.seal(synthetic(systemChain, tag, i))).spoolId);
      } finally {
        await writer.close();
      }
      out['spooled'] = spooled.length;
      const before = await row();
      const owner = await ownerConnection('paper', db.name);
      try {
        await revokeAppend(owner, [kind]);
        try {
          // 3. Start with the lines spooled and the function unexecutable.
          s = spawnMain(kind, name, config.file);
          const t0 = now();
          const { port } = await s.started;
          // Poll the row fast: the first attempt it records must be the failure, and the reader must say UNWRITABLE then.
          let firstChange: Row | null = null;
          const turned = await within(async () => {
            const r = await row();
            if (firstChange === null && r !== null && (r.last_attempt !== before?.last_attempt || r.failure_code !== before?.failure_code || r.last_sealed_seq !== before?.last_sealed_seq)) firstChange = r;
            return firstChange !== null;
          }, 15_000, 10);
          const verdictAt = await reader.read(systemChain);
          out['msFromStartedToFirstAttempt'] = ms(t0);
          out['firstRecordedAttempt'] = firstChange;
          out['readingAfterFirstAttempt'] = verdictAt;
          const fc = firstChange as Row | null;
          ctx.check(`${name}: the first seal attempt after the revoke is recorded`, turned);
          ctx.check(`${name}: that attempt is a FAILURE with DB_42501 (no success in between)`, fc !== null && fc.last_attempt === 'FAILURE' && fc.failure_code === 'DB_42501' && fc.last_sealed_seq === (before?.last_sealed_seq ?? null), fc);
          ctx.check(`${name}: readLedgerWritable on its own row is UNWRITABLE after that one attempt`, verdictAt.verdict === 'UNWRITABLE' && verdictAt.reason === 'LATEST_ATTEMPT_FAILED', verdictAt);
          const r3 = await readyz(port, (x) => x.status === 503);
          const body = JSON.parse(r3.body) as { failed?: string[]; checks?: { name: string; code?: string; detail?: string }[] };
          out['readyzWhileRevoked'] = { status: r3.status, failed: body.failed, ledger: body.checks?.find((c) => c.name === 'ledger') };
          ctx.check(`${name}: readyz reports LEDGER_UNWRITABLE`, r3.status === 503 && (body.failed ?? []).includes('LEDGER_UNWRITABLE'), out['readyzWhileRevoked']);
          await new Promise((r) => setTimeout(r, 4 * PASS_MS));
          ctx.check(`${name}: no spooled line is sealed while EXECUTE is revoked`, (await sealedCounts(spooled)).size === 0);
          ctx.check(`${name}: the main stays up`, s.child.exitCode === null);
        } finally {
          // 4. Restore.
          await grantAppend(owner, [kind]);
        }
      } finally {
        await owner.end();
      }
      const t1 = now();
      const sealed = await within(async () => {
        const m = await sealedCounts(spooled);
        return spooled.every((id) => m.get(id) === 1);
      }, 30_000, 100);
      out['msToSealAfterRestore'] = ms(t1);
      const m = await sealedCounts(spooled);
      ctx.check(`${name}: after the restore every spooled line is sealed exactly once`, sealed && m.size === K && [...m.values()].every((n) => n === 1), Object.fromEntries(m));
      ctx.check(`${name}: its own row reads WRITABLE again`, await within(async () => (await reader.readLedgerWritable(systemChain)) === 'WRITABLE', 10_000, 100));
      const proc = s as Spawned | null;
      if (proc !== null) {
        const r4 = await readyz((await proc.started).port, (x) => x.status === 200);
        ctx.check(`${name}: readyz 200 after the restore`, r4.status === 200, r4.status);
        const exit = await terminate(proc);
        ctx.check(`${name}: SIGTERM exits 0`, exit.code === 0, exit);
        out['stderr'] = proc.stderr();
        s = null;
      }
    });
  } finally {
    const left = s as Spawned | null;
    if (left !== null && left.child.exitCode === null) left.child.kill('SIGKILL');
    await client.close();
    release();
    config.remove();
  }
}

await runDrill(
  'ledger-unexecutable',
  'The own status row of each process on the system chain reads UNWRITABLE within one seal attempt; readyz reports LEDGER_UNWRITABLE; spooled records seal after restore',
  async (ctx) => {
    await drillProcess(ctx, 'worker');
    await drillProcess(ctx, 'executor');
  },
);
