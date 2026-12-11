// Drill: SIGKILL between the spool fsync and the database commit, at least 20 times at
// random points under load (Step 0H-review, G25).
// Expected: on restart every acknowledged record is in the chain exactly once, the torn
// tail is cut and logged, and both verifiers pass.
//
// Each iteration forks fixtures/kill-child.ts (a writer and its sealer in one process,
// appending under load: 4 seals in flight, payloads of 16 B to 6 KB) as a fresh process
// name on one clone's system chain, and SIGKILLs it. Most kills are aimed: the drill picks
// a window (lib/kill-windows.ts) and a random occurrence of it, the child reports when it
// reaches it and waits, and the drill kills it there, so each kill is classified exactly.
// The rest are timer kills at a random moment, classified by the last point the child
// reported (approximate: IPC lags the child). Every window is aimed at least
// MIN_PER_WINDOW times, so at least that many kills land in the middle of a write.
//
// After each kill a fresh owner and sealer (this process) restart on the same spool and
// seal until every acknowledged line is sealed and a pass has ended. Then: every
// acknowledged spool_id is in the chain exactly once; an unacknowledged line is in it at
// most once (D1: a refusal or a crash before the ack means "not acknowledged", never
// "absent"); after a mid-write kill the torn tail is cut (spool.torn_tail_cut, the bytes the
// child wrote) and the cut line is not in the chain. At the end both verifiers run over the
// chain. Usage: node --import tests/setup/network-guard.setup.ts
// scripts/drills/phase-0/sigkill-sealer.ts [--iterations <n>] [--seed <n>]
import { fork } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { dbClientAs, dbClientOptionsAs, reserveConnections, testDatabase } from '../../../tests/helpers/db/harness.ts';
import { processName, sealerRig, TEST_EXEC_ARGV, withConn } from '../../../packages/ledger/tests/lib/ledger-db.ts';
import type { KillChildStart } from './fixtures/kill-child.ts';
import { WINDOWS, type Window } from './lib/kill-windows.ts';
import { argValue, bothVerifiersPass, ms, now, runDrill, sleep, within } from './lib/drill.ts';

const CHILD = join(REPO_ROOT, 'scripts/drills/phase-0/fixtures/kill-child.ts');
const MIN_PER_WINDOW = 4;
const TIMER_KILLS = 4;

interface Torn {
  readonly bytes: number;
  readonly of: number;
  /** The bytes after the last complete line of the prefix: what the restart must cut. */
  readonly partialBytes: number;
  /** The lines of that write not wholly on disk. */
  readonly tornIds: readonly string[];
}

interface KillRun {
  readonly window: string;
  readonly aimed: boolean;
  readonly acked: readonly string[];
  readonly torn: Torn | null;
  readonly signal: string | null;
  readonly halted: string | null;
}

function killOnce(start: KillChildStart, timerMs: number | null): Promise<KillRun> {
  return new Promise((resolve, reject) => {
    const child = fork(CHILD, [], { execArgv: [...TEST_EXEC_ARGV], serialization: 'json', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    const acked: string[] = [];
    let last = 'before-open';
    let window: string | null = null;
    let torn: Torn | null = null;
    let halted: string | null = null;
    let timer: NodeJS.Timeout | null = null;
    // A bound on every iteration: a window that never comes is a failed kill, not a hang.
    const bound = setTimeout(() => {
      window ??= `never reached (last ${last})`;
      child.kill('SIGKILL');
    }, 60_000);
    child.on('message', (raw: unknown) => {
      const m = raw as { type: string; spoolId?: string; window?: string; code?: string } & Partial<Torn>;
      if (m.type === 'ack') acked.push(m.spoolId as string);
      else if (m.type === 'phase') last = m.window as string;
      else if (m.type === 'torn') torn = { bytes: m.bytes as number, of: m.of as number, partialBytes: m.partialBytes as number, tornIds: m.tornIds as string[] };
      else if (m.type === 'halted') halted = m.code ?? null;
      else if (m.type === 'at') {
        window = m.window as string;
        child.kill('SIGKILL');
      } else if (m.type === 'opened' && timerMs !== null) {
        timer = setTimeout(() => {
          // The last point the child reported; 'mid-write' is reported as it starts a write.
          window = `timer:${last === 'mid-write' ? 'about-to-write' : last}`;
          child.kill('SIGKILL');
        }, timerMs);
      }
    });
    child.on('error', reject);
    child.on('exit', (_code, signal) => {
      clearTimeout(bound);
      if (timer !== null) clearTimeout(timer);
      resolve({ window: window ?? `exited by itself (last ${last})`, aimed: timerMs === null, acked, torn, signal, halted });
    });
    child.send(start);
  });
}

await runDrill(
  'sigkill-sealer',
  'Every acknowledged record appears exactly once; torn tail cut and logged; both verifiers pass',
  async (ctx) => {
    const db = testDatabase('paper');
    const iterationsArg = argValue(process.argv, '--iterations');
    const aimedPerWindow = Math.max(MIN_PER_WINDOW, iterationsArg === null ? MIN_PER_WINDOW : Math.ceil((Number(iterationsArg) - TIMER_KILLS) / WINDOWS.length));
    // The plan of kills: every window MIN_PER_WINDOW times, the timer kills among them, shuffled.
    const plan: (Window | null)[] = [...WINDOWS.flatMap((w) => Array.from({ length: aimedPerWindow }, () => w)), ...Array.from({ length: TIMER_KILLS }, () => null)];
    for (let i = plan.length - 1; i > 0; i--) {
      const j = ctx.rng.int(0, i);
      [plan[i], plan[j]] = [plan[j] as Window | null, plan[i] as Window | null];
    }
    const kills: Record<string, unknown>[] = [];
    ctx.data['kills'] = kills;
    let ackedTotal = 0;
    for (const [k, w] of plan.entries()) {
      const name = processName();
      const tag = `drill-sigkill ${name}`;
      const root = mkdtempSync(join(tmpdir(), 'drill-sigkill-'));
      const occurrence = ctx.rng.int(w === 'mid-write' || w === 'after-write-before-fsync' || w === 'after-fsync-before-ack' ? 2 : 1, 40);
      const timerMs = w === null ? ctx.rng.int(100, 1500) : null;
      const release = reserveConnections(1);
      let run: KillRun;
      const t0 = now();
      try {
        run = await killOnce(
          {
            type: 'start',
            root,
            binding: 'paper',
            database: db.name,
            processName: name,
            tag,
            dbClient: dbClientOptionsAs('worker', 'paper', db, { poolSize: 1, transactionTimeoutMs: 7000 }),
            window: w,
            occurrence,
            inFlight: 4,
            seed: ctx.rng.int(0, 2 ** 31),
          },
          timerMs,
        );
      } finally {
        release();
      }
      const killMs = ms(t0);
      ackedTotal += run.acked.length;
      // Restart: a fresh owner and sealer on the same spool, until every acknowledged line is sealed and a pass ended.
      const client = dbClientAs('worker', 'paper', db, { poolSize: 1 });
      const counts = () =>
        withConn('worker', 'paper', async (c) => {
          const rows = await c.query<{ spool_id: string; n: number }>('SELECT r.spool_id, count(*)::int AS n FROM public.ledger_record r WHERE r.payload LIKE $1 GROUP BY r.spool_id', [`%"note":"${tag} %`]);
          return new Map(rows.map((r) => [r.spool_id, r.n]));
        }, db);
      const rig = await sealerRig({ db: client, database: db, processName: name, root, passIntervalMs: 50 });
      let restartOk: boolean;
      try {
        restartOk = await within(async () => {
          const m = await counts();
          return run.acked.every((id) => m.has(id));
        }, 30_000, 100);
        const idleFrom = rig.events.filter((e) => e.type === 'sealer.idle').length;
        await within(() => rig.events.filter((e) => e.type === 'sealer.idle').length > idleFrom, 10_000);
        await sleep(100);
      } finally {
        await rig.close();
        await client.close();
      }
      const m = await counts();
      const missing = run.acked.filter((id) => m.get(id) !== 1);
      const unacked = [...m.keys()].filter((id) => !run.acked.includes(id));
      const dup = [...m.entries()].filter(([, n]) => n !== 1);
      const cut = rig.events.filter((e) => e.type === 'spool.torn_tail_cut');
      const halts = rig.events.filter((e) => e.type === 'sealer.halted');
      const torn = run.torn as Torn | null;
      const record = {
        k,
        window: run.window,
        aimed: run.aimed,
        occurrence: w === null ? null : occurrence,
        timerMs,
        killMs,
        signal: run.signal,
        acked: run.acked.length,
        sealedAckedOnce: run.acked.length - missing.length,
        unackedSealed: unacked.length,
        tornWrite: torn === null ? null : { prefix: torn.bytes, of: torn.of, partial: torn.partialBytes, lines: torn.tornIds.length },
        tornTailCut: cut.map((e) => (e.type === 'spool.torn_tail_cut' ? e.bytes : null)),
        restartHalted: halts.map((e) => (e.type === 'sealer.halted' ? e.code : null)),
      };
      kills.push(record);
      const label = `kill ${String(k)} (${run.window})`;
      ctx.check(`${label}: killed by SIGKILL in its window`, run.signal === 'SIGKILL' && !run.window.startsWith('never') && !run.window.startsWith('exited') && run.halted === null, record);
      ctx.check(`${label}: on restart every acknowledged line is in the chain exactly once`, restartOk && missing.length === 0, { missing: missing.length });
      ctx.check(`${label}: no line is in the chain twice`, dup.length === 0, dup);
      ctx.check(`${label}: the restart sealer did not halt`, halts.length === 0, halts);
      if (run.window === 'mid-write') {
        ctx.check(
          `${label}: the torn tail is cut and logged (spool.torn_tail_cut of the partial line's bytes)`,
          torn !== null && (torn.partialBytes === 0 ? cut.length === 0 : cut.length === 1 && cut[0]?.type === 'spool.torn_tail_cut' && cut[0].bytes === torn.partialBytes),
          { torn, cut },
        );
        ctx.check(`${label}: no torn line is in the chain`, torn !== null && torn.tornIds.every((id) => !m.has(id)), torn?.tornIds);
        ctx.check(`${label}: only lines wholly on disk sealed unacknowledged (D1), at most the in-flight ones`, unacked.length <= 4, unacked.length);
      } else {
        // Only the lines of the flush in progress can be unacknowledged and sealed (D1), never more than in flight.
        ctx.check(`${label}: at most the in-flight unacknowledged lines sealed (D1), each once`, unacked.length <= 4, unacked.length);
      }
      rmSync(root, { recursive: true, force: true });
    }

    const byWindow: Record<string, number> = {};
    for (const r of kills) byWindow[String(r['window'])] = (byWindow[String(r['window'])] ?? 0) + 1;
    ctx.data['killsByWindow'] = byWindow;
    ctx.data['acknowledgedInAll'] = ackedTotal;
    ctx.check('at least 20 kills', kills.length >= 20, kills.length);
    ctx.check('at least one kill in the middle of a write', (byWindow['mid-write'] ?? 0) >= 1, byWindow);
    ctx.check('kills between the spool fsync and the database commit', (byWindow['after-fsync-before-ack'] ?? 0) + (byWindow['after-append-before-commit'] ?? 0) >= 1, byWindow);
    await bothVerifiersPass(ctx, db.name, 'system');
  },
);
