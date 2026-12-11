// X1's phase C (Step 0d2, spec 2.5.1): a TS spool writer with its in-process sealer and a
// Python spool writer with its child sealer, under one spool root, each seal `n` records
// concurrently; resolves when every one of the 2n lines is sealed.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dbClientAs, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import { sealerRig, synthetic, until, withConn } from '../lib/ledger-db.ts';
import { procName, startPyOwner } from './py-owner.ts';

export async function spoolPhase(n: number): Promise<{ ts: string[]; py: string[] }> {
  const root = mkdtempSync(path.join(tmpdir(), 'xl-spools-'));
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  const rig = await sealerRig({ db, database: testDatabase('paper'), processName: procName('xl-ts'), root });
  const py = await startPyOwner({ root, processName: procName('xl-py') });
  try {
    await py.startSealer();
    const [ts, pyIds] = await Promise.all([
      (async () => {
        const ids: string[] = [];
        for (let i = 0; i < n; i++) ids.push((await rig.writer.seal(synthetic(systemChain, `C ts ${String(i)}`))).spoolId);
        return ids;
      })(),
      py.seal(Array.from({ length: n }, (_, i) => `C py ${String(i)}`)),
    ]);
    const all = [...ts, ...pyIds];
    await until(
      () =>
        withConn('worker', 'paper', async (c) => {
          const r = await c.query<{ n: string }>('SELECT count(*)::text AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1::text[])', [all]);
          return r[0]?.n === String(all.length);
        }),
      60_000,
      'both spools sealed',
    );
    return { ts, py: pyIds };
  } finally {
    await py.stopSealer().catch(() => undefined);
    await py.close();
    await rig.close();
    await db.close();
    rmSync(root, { recursive: true, force: true });
  }
}
