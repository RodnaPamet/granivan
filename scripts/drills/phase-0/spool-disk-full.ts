// Drill: the spool disk filled to its last megabyte (Step 0H-review, G25).
// Expected: the writer refuses to acknowledge (LEDGER_SPOOL_UNWRITABLE) rather than
// acknowledge without fsync.
//
// The spool lives on a small file system the caller mounts (the workflow mounts a tmpfs
// with sudo) and names with --spool-dir. The drill fills it with one file to its last
// megabyte, then seals lines of 2 to 8 KB, several in flight, until the writer refuses.
// Every acknowledged line must be a complete line in a spool file at that moment (checked
// before any sealer runs, so nothing has deleted a file), every later seal must be refused
// with LEDGER_SPOOL_UNWRITABLE while the disk is full, and once the filler is removed a
// sealer seals every acknowledged line exactly once (a refused line seals at most once:
// "not acknowledged", never "absent", D1). tmpfs has no device to flush, so its fsync
// proves the ordering (no ack before the fsync call returns), not the durability.
// Usage: node --import tests/setup/network-guard.setup.ts scripts/drills/phase-0/spool-disk-full.ts --spool-dir <mount>
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statfsSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { dbClientAs, testDatabase } from '../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../../packages/ledger/src/chain-id.ts';
import { spoolDir } from '../../../packages/ledger/src/spool/files.ts';
import { processName, sealerRig, synthetic, withConn } from '../../../packages/ledger/tests/lib/ledger-db.ts';
import { argValue, runDrill, within } from './lib/drill.ts';

const TMPFS_MAGIC = 0x01021994;
const MIB = 1024 * 1024;

function freeBytes(dir: string): number {
  const s = statfsSync(dir);
  return Number(s.bavail) * Number(s.bsize);
}

/** spool_id of every complete (newline-terminated) line in the process's spool files. */
function completeLinesOnDisk(dir: string): { ids: Set<string>; tornBytes: number } {
  const ids = new Set<string>();
  let tornBytes = 0;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.jsonl'))) {
    const text = readFileSync(join(dir, f), 'utf8');
    const lastNl = text.lastIndexOf('\n');
    tornBytes += text.length - (lastNl + 1);
    for (const line of text.slice(0, lastNl + 1).split('\n')) {
      if (line === '') continue;
      const id = (JSON.parse(line) as { spool_id?: unknown }).spool_id;
      if (typeof id === 'string') ids.add(id);
    }
  }
  return { ids, tornBytes };
}

await runDrill('spool-disk-full', 'The writer refuses to acknowledge with LEDGER_SPOOL_UNWRITABLE', async (ctx) => {
  const mount = argValue(process.argv, '--spool-dir');
  if (mount === null) throw new Error('--spool-dir <directory on a small file system> is required');
  const fsType = Number(statfsSync(mount).type);
  ctx.data['fileSystem'] = { mount, type: `0x${fsType.toString(16)}`, tmpfs: fsType === TMPFS_MAGIC, totalBytes: Number(statfsSync(mount).blocks) * Number(statfsSync(mount).bsize) };
  ctx.check('the spool directory is on a tmpfs (a disk the drill can fill)', fsType === TMPFS_MAGIC, ctx.data['fileSystem']);

  const root = mkdtempSync(join(mount, 'spool-'));
  const filler = join(mount, 'filler');
  const db = testDatabase('paper');
  const client = dbClientAs('worker', 'paper', db);
  const name = processName();
  const tag = `drill-disk-full ${name}`;
  // The writer first, and no sealer yet: nothing deletes a spool file while the acks are checked.
  const rig = await sealerRig({ db: client, database: db, processName: name, root, start: false });
  try {
    // Fill to the last megabyte.
    const fd = openSync(filler, 'w', 0o600);
    try {
      const chunk = Buffer.alloc(MIB, 0x61);
      while (freeBytes(mount) > 2 * MIB) writeSync(fd, chunk);
      const rest = freeBytes(mount) - MIB;
      if (rest > 0) writeSync(fd, chunk.subarray(0, rest));
    } finally {
      closeSync(fd);
    }
    ctx.data['freeAfterFill'] = freeBytes(mount);
    ctx.check('the disk is filled to its last megabyte', freeBytes(mount) <= MIB + 64 * 1024, ctx.data['freeAfterFill']);

    const acked: string[] = [];
    const refusals: { code: string; spoolId: string | null }[] = [];
    let other: string | null = null;
    let n = 0;
    // Waves of 4 seals in flight, until 5 waves in a row are refused whole. A smaller line
    // may still fit after a larger one was refused, so an ack after a refusal is not wrong;
    // an ack whose line is not on disk is (checked below).
    let refusedWaves = 0;
    while (refusedWaves < 5 && n < 5000) {
      let waveAcked = 0;
      const wave = Array.from({ length: 4 }, () => {
        const i = n++;
        const note = `${tag} ${String(i)} ${'x'.repeat(ctx.rng.int(2000, 8000))}`;
        return rig.writer.seal(synthetic(systemChain, note, i)).then(
          (a) => {
            acked.push(a.spoolId);
            waveAcked++;
          },
          (err: unknown) => {
            const e = err as { code?: string; spoolId?: string; message?: string };
            if (e.code === 'LEDGER_SPOOL_UNWRITABLE' || /^LEDGER_SPOOL_UNWRITABLE/.test(e.message ?? '')) refusals.push({ code: 'LEDGER_SPOOL_UNWRITABLE', spoolId: e.spoolId ?? null });
            else other ??= `refused with another error: ${e.message ?? String(err)}`;
          },
        );
      });
      await Promise.all(wave);
      refusedWaves = waveAcked === 0 ? refusedWaves + 1 : 0;
    }
    ctx.data['attempts'] = n;
    ctx.data['acknowledged'] = acked.length;
    ctx.data['refused'] = refusals.length;
    ctx.check('the writer acknowledged lines until the disk filled', acked.length > 0);
    ctx.check('the writer refused with LEDGER_SPOOL_UNWRITABLE once the disk was full', refusals.length > 0);
    ctx.check('every refusal is LEDGER_SPOOL_UNWRITABLE, no other error', other === null, other);
    ctx.check('the full disk refuses every seal (5 waves in a row refused whole)', refusedWaves === 5);

    const dir = spoolDir(root, 'paper', name);
    const disk = completeLinesOnDisk(dir);
    ctx.data['onDisk'] = { completeLines: disk.ids.size, tornTailBytes: disk.tornBytes };
    const missing = acked.filter((id) => !disk.ids.has(id));
    ctx.check('every acknowledged line is a complete line in the spool (no ack without the line on disk)', missing.length === 0, missing.slice(0, 5));

    // Recovery: free the disk, start the sealer; every acknowledged line seals exactly once.
    rmSync(filler);
    await rig.sealer.start();
    const counts = async () =>
      withConn('worker', 'paper', async (c) => {
        const rows = await c.query<{ spool_id: string; n: number }>('SELECT r.spool_id, count(*)::int AS n FROM public.ledger_record r WHERE r.payload LIKE $1 GROUP BY r.spool_id', [`%${tag} %`]);
        return new Map(rows.map((r) => [r.spool_id, r.n]));
      }, db);
    const sealedAll = await within(async () => {
      const m = await counts();
      return acked.every((id) => m.get(id) === 1);
    }, 60_000, 200);
    await within(() => rig.events.some((e) => e.type === 'sealer.idle'), 10_000);
    const m = await counts();
    ctx.check('after recovery every acknowledged line is sealed exactly once', sealedAll && acked.every((id) => m.get(id) === 1));
    const unacked = [...m.keys()].filter((id) => !acked.includes(id));
    ctx.data['refusedLinesSealedAnyway'] = unacked.length;
    ctx.check('no line is sealed twice; a refused line seals at most once (D1)', [...m.values()].every((v) => v === 1));
    ctx.data['tornTailCuts'] = rig.events.filter((e) => e.type === 'spool.torn_tail_cut');
  } finally {
    await rig.close();
    await client.close();
    if (existsSync(filler)) rmSync(filler);
    rmSync(root, { recursive: true, force: true });
  }
});
