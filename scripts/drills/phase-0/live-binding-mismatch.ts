// Drill: one paper spool line in the live sealer's spool directory (Step 0H-review).
// Expected: the sealer stops at that line with LEDGER_SPOOL_BINDING_MISMATCH, nothing is
// sealed into the live chain, and no later line is skipped past it.
//
// The live sealer is built from packages/ledger in the harness against a clone of the live
// template (built from the migrations as granivan_live is), as worker_live; the live
// brake (LIVE_BINDING_ENABLED) is never touched, and no live process main runs. The file
// holds, in order: live line A, the paper line, live line B; the active file of the
// sealer's own writer holds live line C. A before the paper line may seal; the paper line
// and B never do, and the sealer halts at the paper line.
// Usage: node --import tests/setup/network-guard.setup.ts scripts/drills/phase-0/live-binding-mismatch.ts
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dbClientAs, testDatabase } from '../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../../packages/ledger/src/chain-id.ts';
import { prepareRecord } from '../../../packages/ledger/src/record.ts';
import { LEDGER_RECORD_TYPES } from '../../../packages/ledger/src/record-types.ts';
import { spoolFileName } from '../../../packages/ledger/src/spool/files.ts';
import { encodeSpoolLine } from '../../../packages/ledger/src/spool/line.ts';
import { maxSeq, processName, sealerRig, synthetic, withConn } from '../../../packages/ledger/tests/lib/ledger-db.ts';
import { runDrill, within } from './lib/drill.ts';

await runDrill(
  'live-binding-mismatch',
  'The sealer stops with LEDGER_SPOOL_BINDING_MISMATCH; nothing reaches the live chain; nothing is skipped',
  async (ctx) => {
    const live = testDatabase('live');
    const paper = testDatabase('paper');
    const name = processName();
    const tag = `drill-binding ${name}`;
    const root = mkdtempSync(join(tmpdir(), 'drill-binding-'));
    const dir = join(root, 'live', name);
    mkdirSync(join(root, 'live'), { mode: 0o700 });
    mkdirSync(dir, { mode: 0o700 });
    const line = (binding: 'paper' | 'live', database: string, note: string) => {
      const id = crypto.randomUUID();
      return { id, bytes: Buffer.from(encodeSpoolLine(prepareRecord(synthetic(systemChain, `${tag} ${note}`), LEDGER_RECORD_TYPES), id, { process: name, binding, database }).bytes) };
    };
    const a = line('live', live.name, 'A before');
    const p = line('paper', paper.name, 'the paper line');
    const b = line('live', live.name, 'B after');
    const planted = join(dir, spoolFileName(name, 1n));
    const before = Buffer.concat([a.bytes, p.bytes, b.bytes]);
    writeFileSync(planted, before, { mode: 0o600 });
    ctx.data['plantedOffsets'] = { paperLineAt: a.bytes.length, laterLineAt: a.bytes.length + p.bytes.length };

    const count = (ids: readonly string[]) =>
      withConn('worker', 'live', async (c) => {
        const [r] = await c.query<{ n: number }>('SELECT count(*)::int AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1)', [ids]);
        return r?.n ?? 0;
      }, live);
    const tagged = () =>
      withConn('worker', 'live', async (c) => {
        const rows = await c.query<{ spool_id: string }>('SELECT r.spool_id FROM public.ledger_record r WHERE r.payload LIKE $1', [`%${tag}%`]);
        return rows.map((r) => r.spool_id);
      }, live);

    const startSeq = await withConn('worker', 'live', (c) => maxSeq(c, 'system'), live);
    const db = dbClientAs('worker', 'live', live);
    const rig = await sealerRig({ db, database: live, processName: name, root });
    try {
      const c = await rig.writer.seal(synthetic(systemChain, `${tag} C in the active file`));
      const halted = await within(() => rig.sealer.state === 'HALTED', 15_000);
      ctx.check('the live sealer halts', halted, rig.sealer.state);
      ctx.check('with LEDGER_SPOOL_BINDING_MISMATCH', rig.sealer.haltCode === 'LEDGER_SPOOL_BINDING_MISMATCH', rig.sealer.haltCode);
      const ev = rig.events.find((e) => e.type === 'sealer.halted');
      ctx.data['haltEvent'] = ev ?? null;
      ctx.check(
        'it stops at the paper line (file 1, at the byte offset of the paper line)',
        ev !== undefined && ev.type === 'sealer.halted' && ev.file !== null && ev.file.endsWith(spoolFileName(name, 1n)) && ev.line === a.bytes.length,
        ev,
      );
      // Give a halted sealer time to do anything it should not.
      await new Promise((r) => setTimeout(r, 1000));
      const sealedIds = await tagged();
      ctx.data['sealedSpoolIds'] = sealedIds;
      ctx.data['lineIds'] = { a: a.id, paper: p.id, b: b.id, c: c.spoolId };
      ctx.check('the paper line is not in the live chain', (await count([p.id])) === 0);
      ctx.check('no line after it is sealed (B, and C in the later file)', (await count([b.id, c.spoolId])) === 0);
      ctx.check('nothing but line A (before the paper line) reached the live chain', sealedIds.every((id) => id === a.id), sealedIds);
      const endSeq = await withConn('worker', 'live', (c2) => maxSeq(c2, 'system'), live);
      ctx.data['liveSystemSeq'] = { before: startSeq.toString(), after: endSeq.toString() };
      ctx.check('the live chain grew by at most line A', endSeq - startSeq === BigInt(sealedIds.length) && sealedIds.length <= 1);
      ctx.check('the planted file is kept, unchanged', readdirSync(dir).includes(spoolFileName(name, 1n)) && readFileSync(planted).equals(before));
    } finally {
      await rig.close();
      await db.close();
    }
  },
);
