// X4 (Step 0d2, spec 3.3): a Python spool owner killed with SIGKILL loses no acknowledged line
// and seals none twice, whichever language reseals its spool. The crash child is
// granivan_core.testing.ledger_crash_child; 5 iterations of each case, as 0d.
// (a)  Killed after its kill_after-th ack was read by this test, no sealer running: a fresh
//      Python owner and child sealer seal every acked line exactly once, none replayed.
// (a′) Killed right after a file fsync, before that line's ack: every acked line is sealed
//      once; the unacked line is sealed once or absent, and the test records which.
// (b)  Killed after the in-process sealer's append committed, before its cursor advanced:
//      the restarted sealer's append of that line returns replayed: true; still one row.
// (c)  As (a), resealed by a TS sealer under the same process name (ownership is by name and
//      lock, not by language). Every case ends with the TS verifier on the system chain.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { dbClientAs, rolePasswordFile, runRecord, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import { spawnPythonChild } from '../../../../tests/helpers/python-child.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { sealerRig, until, withConn } from '../lib/ledger-db.ts';
import { procName, startPyOwner } from './py-owner.ts';

jest.setTimeout(240_000);

type Mode = 'after_ack_printed' | 'after_fsync' | 'after_append_commit';
interface CrashRun {
  readonly acked: string[];
  readonly committed: { spool_id: string; replayed: boolean } | null;
  readonly signal: NodeJS.Signals | null;
  readonly aboutToKill: boolean;
}

const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

function runCrashChild(start: Record<string, unknown>): Promise<CrashRun> {
  return new Promise((resolve, reject) => {
    const child = spawnPythonChild({ module: 'granivan_core.testing.ledger_crash_child', args: [] });
    const acked: string[] = [];
    let committed: CrashRun['committed'] = null;
    let aboutToKill = false;
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
    createInterface({ input: child.stdout }).on('line', (text) => {
      const m = JSON.parse(text) as { type: string; spool_id?: string; replayed?: boolean };
      if (m.type === 'ack') acked.push(m.spool_id as string);
      if (m.type === 'committed') committed = { spool_id: m.spool_id as string, replayed: m.replayed as boolean };
      if (m.type === 'about-to-kill') {
        aboutToKill = true;
        child.stdin.write('kill-ok\n');
      }
    });
    child.on('error', reject);
    // The child runs under uv, which reports its Python process's SIGKILL as exit code 137.
    child.on('exit', (code, signal) => {
      if (signal !== 'SIGKILL' && code !== 128 + 9) reject(new Error(`crash child ended without SIGKILL (${String(code)}, ${String(signal)}): ${stderr}`));
      else resolve({ acked, committed, signal: 'SIGKILL', aboutToKill });
    });
    child.stdin.write(`${JSON.stringify(start)}\n`);
  });
}

async function countsByTag(tag: string): Promise<Map<string, number>> {
  return withConn('worker', 'paper', async (c) => {
    const rows = await c.query<{ spool_id: string; n: number }>('SELECT r.spool_id, count(*)::int AS n FROM public.ledger_record r WHERE r.payload LIKE $1 GROUP BY r.spool_id', [`%${tag}%`]);
    return new Map(rows.map((r) => [r.spool_id, r.n]));
  });
}

async function crash(mode: Mode, count: number, killAfter: number): Promise<{ root: string; name: string; run: CrashRun }> {
  const root = mkdtempSync(path.join(tmpdir(), 'xl-crash-'));
  roots.push(root);
  const name = procName('xl-crash');
  const rec = runRecord();
  const run = await runCrashChild({
    mode,
    count,
    kill_after: killAfter,
    tag: name,
    spool_root: root,
    binding: 'paper',
    database: testDatabase('paper').name,
    process_name: name,
    host: rec.host,
    port: rec.port,
    role_base: 'worker',
    password_file: rolePasswordFile('worker', 'paper'),
  });
  return { root, name, run };
}

/** A fresh Python owner and child sealer for `name`; resolves with its sealed events once `expected` lines of `tag` are sealed and a pass ended. */
async function resealInPython(root: string, name: string, expected: (n: number) => boolean): Promise<Record<string, unknown>[]> {
  const py = await startPyOwner({ root, processName: name });
  try {
    await py.startSealer();
    await until(async () => expected((await countsByTag(name)).size), 20_000, 'the spool resealed');
    await until(async () => (await py.events()).some((e) => e['type'] === 'sealer.idle'), 5_000, 'a pass ended');
    return (await py.events()).filter((e) => e['type'] === 'sealer.sealed');
  } finally {
    await py.stopSealer().catch(() => undefined);
    await py.close();
  }
}

async function systemChainVerifies(): Promise<boolean> {
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  try {
    return (await verifyChain(postgresChainSource(db), 'system')).ok;
  } finally {
    await db.close();
  }
}

test('(a) 5 iterations: killed after an ack was read; a Python sealer seals every acked line once, none replayed', async () => {
  for (let i = 0; i < 5; i++) {
    const { root, name, run } = await crash('after_ack_printed', 6, 2 + i);
    expect([run.signal, run.aboutToKill, run.acked.length]).toEqual(['SIGKILL', true, 2 + i]);
    const sealed = await resealInPython(root, name, (n) => n === run.acked.length);
    const counts = await countsByTag(name);
    for (const id of run.acked) expect([id, counts.get(id)]).toEqual([id, 1]);
    expect(counts.size).toBe(run.acked.length);
    expect(sealed.map((e) => e['replayed'])).toEqual(run.acked.map(() => false));
  }
  expect(await systemChainVerifies()).toBe(true);
});

test("(a′) 5 iterations: killed after a file fsync, before its ack; acked lines seal once, the unacked one once or never", async () => {
  const unackedOutcomes: string[] = [];
  for (let i = 0; i < 5; i++) {
    const { root, name, run } = await crash('after_fsync', 6, 2 + i);
    expect([run.signal, run.acked.length]).toEqual(['SIGKILL', 1 + i]);
    await resealInPython(root, name, (n) => n >= run.acked.length);
    const counts = await countsByTag(name);
    for (const id of run.acked) expect([id, counts.get(id)]).toEqual([id, 1]);
    const unacked = [...counts.entries()].filter(([id]) => !run.acked.includes(id));
    expect(unacked.length).toBeLessThanOrEqual(1);
    for (const [, n] of unacked) expect(n).toBe(1);
    unackedOutcomes.push(unacked.length === 1 ? 'sealed once' : 'absent');
  }
  // Recorded, as 0d's kill-before-fsync: the fsync completed, so the line is expected to seal.
  expect(unackedOutcomes).toEqual(Array.from({ length: 5 }, () => 'sealed once'));
  expect(await systemChainVerifies()).toBe(true);
});

test('(b) 5 iterations: killed after the append committed, before the cursor advanced; the restart replays it, one row', async () => {
  for (let i = 0; i < 5; i++) {
    const { root, name, run } = await crash('after_append_commit', 2, 0);
    expect(run.signal).toBe('SIGKILL');
    expect(run.committed).toMatchObject({ replayed: false });
    const first = (run.committed as unknown as { spool_id: string }).spool_id;
    const sealed = await resealInPython(root, name, (n) => n === 2);
    const counts = await countsByTag(name);
    expect([...counts.values()]).toEqual([1, 1]);
    expect(counts.get(first)).toBe(1);
    // The restart reads the file from offset 0: its first append is the committed line again.
    expect(sealed.map((e) => e['replayed'])).toEqual([true, false]);
  }
  expect(await systemChainVerifies()).toBe(true);
});

test('(c) 5 iterations: as (a), resealed by a TS sealer under the same process name', async () => {
  for (let i = 0; i < 5; i++) {
    const { root, name, run } = await crash('after_ack_printed', 6, 2 + i);
    expect([run.signal, run.acked.length]).toEqual(['SIGKILL', 2 + i]);
    const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
    const rig = await sealerRig({ db, database: testDatabase('paper'), processName: name, root });
    try {
      await until(async () => (await countsByTag(name)).size === run.acked.length, 20_000, 'acked lines sealed by TS');
      await until(() => rig.events.some((e) => e.type === 'sealer.idle'), 5_000, 'a pass ended');
      const sealed = rig.events.filter((e) => e.type === 'sealer.sealed');
      expect(sealed.map((e) => (e as { replayed: boolean }).replayed)).toEqual(run.acked.map(() => false));
    } finally {
      await rig.close();
      await db.close();
    }
    const counts = await countsByTag(name);
    for (const id of run.acked) expect([id, counts.get(id)]).toEqual([id, 1]);
    expect(counts.size).toBe(run.acked.length);
  }
  expect(await systemChainVerifies()).toBe(true);
});
