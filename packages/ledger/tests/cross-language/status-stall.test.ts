// X5 (Step 0d2, spec 3.3; OD-86): a TS sealer (in process) and a Python child sealer keep their
// own ledger_status rows on `system`, passing every 100 ms. SIGSTOP the Python child: within
// 5 s its row reads UNWRITABLE / SEALER_STALE (seen limit 1,500 ms) while the TS sealer's row
// on the same chain reads WRITABLE, through the SQL function, the TS reader and the Python
// reader alike. SIGCONT, and it reads WRITABLE again within 5 s.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dbClientAs, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import { systemChain } from '../../src/chain-id.ts';
import { createLedgerWritableReader } from '../../src/status.ts';
import { sealerRig, until, verdict, withConn } from '../lib/ledger-db.ts';
import { procName, startPyOwner } from './py-owner.ts';

jest.setTimeout(60_000);

const SEEN_MS = 1500;

test('a stalled Python sealer reads UNWRITABLE while the TS sealer on the same chain is fresh, and recovers', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'xl-stall-'));
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 2 });
  const ts = await sealerRig({ db, database: testDatabase('paper'), processName: procName('xl-ts'), root, passIntervalMs: 100 });
  const py = await startPyOwner({ root, processName: procName('xl-py') });
  const tsReader = (name: string) => createLedgerWritableReader({ db, processName: name, sealerSeenLimitMs: SEEN_MS, oldestUnsealedLimitMs: 60_000 });
  const pyRead = async (name: string) => {
    const r = await py.driver.send({ cmd: 'read_writable', chain: 'system', process_name: name, seen_ms: SEEN_MS, unsealed_ms: 60_000 });
    return { verdict: r['verdict'], reason: r['reason'] };
  };
  const sql = (name: string) => withConn('worker', 'paper', (c) => verdict(c, 'system', name, SEEN_MS, 60_000));
  try {
    const child = await py.startSealer({ passIntervalMs: 100 });
    await until(async () => (await sql(py.processName)).verdict === 'WRITABLE', 5_000, 'the Python row written');
    await until(async () => (await sql(ts.processName)).verdict === 'WRITABLE', 5_000, 'the TS row written');

    process.kill(child, 'SIGSTOP');
    try {
      await until(async () => (await sql(py.processName)).reason === 'SEALER_STALE', 5_000, 'the Python row stale');
      const stale = { verdict: 'UNWRITABLE', reason: 'SEALER_STALE' };
      const fresh = { verdict: 'WRITABLE', reason: 'OK' };
      expect(await sql(py.processName)).toEqual(stale);
      expect(await sql(ts.processName)).toEqual(fresh);
      expect(await tsReader(py.processName).read(systemChain)).toEqual(stale);
      expect(await tsReader(ts.processName).read(systemChain)).toEqual(fresh);
      expect(await pyRead(py.processName)).toEqual(stale);
      expect(await pyRead(ts.processName)).toEqual(fresh);
    } finally {
      process.kill(child, 'SIGCONT');
    }
    await until(async () => (await sql(py.processName)).verdict === 'WRITABLE', 5_000, 'the Python row fresh again');
  } finally {
    await py.stopSealer().catch(() => undefined);
    await py.close();
    await ts.close();
    await db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
