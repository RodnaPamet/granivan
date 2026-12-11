// X3 (Step 0d2, spec 3.3): one spool format and one ownership rule in both languages.
// - A Python writer's 50 lines are sealed by the Python child sealer, and TS verifies the chain.
// - A TS sealer refuses a Python file copied into its directory, and a file renamed for it
//   whose lines name the Python process, with LEDGER_SPOOL_NOT_OWNED; a Python sealer
//   refuses a TS file the same two ways.
// - A live Python owner lock makes TS openSpool on that directory fail LEDGER_SPOOL_LOCKED,
//   and the reverse; after the Python owner is SIGKILLed, TS removes its lock as stale.
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dbClientAs, testDatabase } from '../../../../tests/helpers/db/harness.ts';
import { codeOf } from '@granivan/core';
import { systemChain } from '../../src/chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../../src/record-types.ts';
import { spoolFileName } from '../../src/spool/files.ts';
import { openSpool } from '../../src/spool/writer.ts';
import { postgresChainSource, verifyChain } from '../../src/verify/verify.ts';
import { sealerRig, synthetic, until, withConn } from '../lib/ledger-db.ts';
import { procName, startPyOwner } from './py-owner.ts';

jest.setTimeout(120_000);

const roots: string[] = [];
const newRoot = () => {
  const r = mkdtempSync(path.join(tmpdir(), 'xl-own-'));
  roots.push(r);
  return r;
};
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});
const dirOf = (root: string, name: string) => path.join(root, 'paper', name);
const spoolFiles = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort();

test("a Python writer's lines are sealed by the Python child sealer; TS verifies the chain", async () => {
  const py = await startPyOwner({ root: newRoot(), processName: procName('xl-py') });
  try {
    await py.startSealer();
    const ids = await py.seal(Array.from({ length: 50 }, (_, i) => `own ${String(i)}`));
    await until(
      () =>
        withConn('worker', 'paper', async (c) => (await c.query<{ n: string }>('SELECT count(*)::text AS n FROM public.ledger_record r WHERE r.spool_id = ANY($1::text[])', [ids]))[0]?.n === '50'),
      30_000,
      'sealed',
    );
  } finally {
    await py.stopSealer();
    await py.close();
  }
  const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
  try {
    expect(await verifyChain(postgresChainSource(db), 'system')).toMatchObject({ ok: true });
  } finally {
    await db.close();
  }
});

describe('a TS sealer refuses Python files', () => {
  /** A Python owner writes `count` lines (no sealer) and stops; returns its spool directory. */
  async function pythonFile(): Promise<{ dir: string; name: string }> {
    const root = newRoot();
    const py = await startPyOwner({ root, processName: procName('xl-py') });
    await py.seal(['py line 1', 'py line 2']);
    await py.close();
    return { dir: dirOf(root, py.processName), name: py.processName };
  }

  test.each([
    ['copied under its own name', (from: { dir: string; name: string }, toDir: string) => copyFileSync(path.join(from.dir, spoolFiles(from.dir)[0] as string), path.join(toDir, spoolFiles(from.dir)[0] as string))],
    ['renamed for the TS process, its lines naming Python', (from: { dir: string; name: string }, toDir: string, tsName: string) => copyFileSync(path.join(from.dir, spoolFiles(from.dir)[0] as string), path.join(toDir, spoolFileName(tsName, 0n)))],
  ])('%s: LEDGER_SPOOL_NOT_OWNED', async (_n, plant) => {
    const from = await pythonFile();
    const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
    const rig = await sealerRig({ db, database: testDatabase('paper'), processName: procName('xl-ts'), start: false, root: newRoot() });
    try {
      plant(from, dirOf(rig.root, rig.processName), rig.processName);
      await rig.sealer.start();
      await until(() => rig.sealer.state === 'HALTED', 10_000, 'HALTED');
      expect(rig.sealer.haltCode).toBe('LEDGER_SPOOL_NOT_OWNED');
    } finally {
      await rig.close();
      await db.close();
    }
  });
});

describe('a Python sealer refuses TS files', () => {
  test.each([['copied under its own name'], ['renamed for the Python process']])('%s: LEDGER_SPOOL_NOT_OWNED', async (how) => {
    const db = dbClientAs('worker', 'paper', undefined, { poolSize: 1 });
    const ts = await sealerRig({ db, database: testDatabase('paper'), processName: procName('xl-ts'), start: false, root: newRoot() });
    await ts.writer.seal(synthetic(systemChain, 'ts line'));
    const tsDir = dirOf(ts.root, ts.processName);
    const tsFile = spoolFiles(tsDir)[0] as string;
    const py = await startPyOwner({ root: newRoot(), processName: procName('xl-py') });
    try {
      const pyDir = dirOf(py.root, py.processName);
      copyFileSync(path.join(tsDir, tsFile), path.join(pyDir, how.startsWith('copied') ? tsFile : spoolFileName(py.processName, 0n)));
      await py.startSealer();
      let halted: Record<string, unknown> | undefined;
      await until(
        async () => {
          halted = (await py.events()).find((e) => e['type'] === 'sealer.halted');
          return halted !== undefined;
        },
        10_000,
        'halted',
      );
      expect(halted?.['code']).toBe('LEDGER_SPOOL_NOT_OWNED');
    } finally {
      await py.close();
      await ts.close();
      await db.close();
    }
  });
});

test('a live owner lock in either language refuses the other; a SIGKILLed Python owner is stale to TS', async () => {
  const root = newRoot();
  const name = procName('xl-lock');
  const database = testDatabase('paper').name;
  const open = () => openSpool({ spoolRoot: root, binding: 'paper', database, processName: name, registry: LEDGER_RECORD_TYPES });

  const py = await startPyOwner({ root, processName: name });
  const refused = await open().then(
    () => 'opened',
    (e: unknown) => codeOf(e) ?? (e as { code?: string }).code,
  );
  expect(refused).toBe('LEDGER_SPOOL_LOCKED');

  // The Python process itself, not the uv process that started it.
  process.kill(py.pid, 'SIGKILL');
  await until(() => {
    try {
      process.kill(py.pid, 0);
      return false;
    } catch {
      return true;
    }
  }, 5_000, 'the Python owner gone');
  await py.close();
  const lockEvents: unknown[] = [];
  const ts = await openSpool({ spoolRoot: root, binding: 'paper', database, processName: name, registry: LEDGER_RECORD_TYPES, onLockEvent: (e) => lockEvents.push(e) });
  try {
    expect(lockEvents).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'spool.stale_lock_removed' })]));
    const other = await startPyOwner({ root, processName: name, open: false });
    try {
      const r = await other.driver.send({ cmd: 'spool_open', spool_root: root, binding: 'paper', database, process_name: name });
      expect(r).toMatchObject({ ok: false, code: 'LEDGER_SPOOL_LOCKED' });
    } finally {
      await other.close();
    }
  } finally {
    await ts.close();
  }
});
