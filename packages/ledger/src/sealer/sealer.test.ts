// Spec 2.4.6 and 2.4.8: the sealer with an in-memory port and the real file system.
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@granivan/core';
import { systemChain, type ChainId } from '../chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../record-types.ts';
import { dbError, FakePort, until } from '../testing/fake-port.ts';
import { recordingFs } from '../testing/recording-fs.ts';
import { openSpool, type SpoolWriter } from '../spool/writer.ts';
import { createSealer, type Sealer, type SealerEvent } from './sealer.ts';

jest.setTimeout(20_000);

const A = '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7' as ChainId;
const B = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' as ChainId;
const rec = (n: number, chainId: ChainId = systemChain) => ({ chainId, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: `r${n}`, n }, payloadRefs: [] });

interface Rig {
  root: string;
  dir: string;
  port: FakePort;
  writer: SpoolWriter;
  sealer: Sealer;
  events: SealerEvent[];
  fs: ReturnType<typeof recordingFs>;
}

const open: Rig[] = [];
afterEach(async () => {
  for (const r of open.splice(0)) {
    await r.sealer.stop().catch(() => undefined);
    await r.writer.close().catch(() => undefined);
  }
});

async function rig(o: { port?: FakePort; root?: string; chains?: ChainId[]; passIntervalMs?: number; start?: boolean } = {}): Promise<Rig> {
  const root = o.root ?? mkdtempSync(join(tmpdir(), 'ledger-sealer-'));
  const port = o.port ?? new FakePort();
  const fs = recordingFs();
  const events: SealerEvent[] = [];
  let sealerRef: Sealer | null = null;
  const writer = await openSpool({
    spoolRoot: root,
    binding: 'paper',
    database: 'granivan_paper',
    processName: 'worker-paper',
    registry: LEDGER_RECORD_TYPES,
    onAccepted: () => sealerRef?.wake(),
    onSpoolHealth: (h) => sealerRef?.reportSpoolHealth(h),
  });
  const sealer = createSealer({
    spoolRoot: root,
    binding: 'paper',
    database: 'granivan_paper',
    processName: 'worker-paper',
    owner: writer.owner,
    db: port,
    lockTimeoutMs: 1000,
    passIntervalMs: o.passIntervalMs ?? 20,
    chains: o.chains ?? [],
    registry: LEDGER_RECORD_TYPES,
    clock: systemClock,
    events: (e) => events.push(e),
    fs,
  });
  sealerRef = sealer;
  const r = { root, dir: join(root, 'paper', 'worker-paper'), port, writer, sealer, events, fs };
  open.push(r);
  if (o.start !== false) await sealer.start();
  return r;
}

test('seals in order; SEEN on system every pass even with only account lines', async () => {
  const r = await rig();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push((await r.writer.seal(rec(i, A))).spoolId);
  await until(() => r.port.order.length === 5, 5000, 'five sealed');
  expect(r.port.order).toEqual(ids);
  const before = r.port.writesFor('system').length;
  await until(() => r.port.writesFor('system').length >= before + 3, 5000, 'system SEEN rounds');
  expect(r.port.writesFor('system').every((w) => w.event === 'SEEN')).toBe(true);
});

test('a terminal refusal halts at that line: nothing after it is sealed, FAILURE on every owned row', async () => {
  const port = new FakePort();
  port.appendScript = [null, dbError.chainUnknown()];
  const r = await rig({ port, chains: [B] });
  await r.writer.seal(rec(1, A));
  await r.writer.seal(rec(2, A));
  await r.writer.seal(rec(3, A));
  await until(() => r.sealer.state === 'HALTED', 5000, 'HALTED');
  expect(r.sealer.haltCode).toBe('LEDGER_CHAIN_UNKNOWN');
  expect(port.order).toHaveLength(1);
  for (const chain of ['system', A, B]) {
    expect(port.writesFor(chain).at(-1)).toMatchObject({ event: 'FAILURE', code: 'LEDGER_CHAIN_UNKNOWN' });
  }
  expect(r.events.some((e) => e.type === 'sealer.halted')).toBe(true);
  // halt() sets HALTED and emits before it releases the lock: wait for the release, do not race it.
  await until(() => !readdirSync(r.dir).some((n) => n.startsWith('lock.sealer.')), 5000, 'the sealer lock released');
});

test.each([
  ['a lock timeout (55P03)', dbError.lockTimeout, 'LEDGER_LOCK_TIMEOUT'],
  ['a revoked EXECUTE (42501)', dbError.revoked, 'DB_42501'],
  ['a dropped connection', dbError.connection, 'DB_CONNECTION'],
])('%s is retried on the same line after a back-off, never skipped', async (_n, make, code) => {
  const port = new FakePort();
  port.appendScript = [make(), make()];
  const r = await rig({ port });
  const a = await r.writer.seal(rec(1));
  const b = await r.writer.seal(rec(2));
  await until(() => port.order.length === 2, 5000, 'both sealed');
  expect(port.order).toEqual([a.spoolId, b.spoolId]);
  expect(port.appendCalls.slice(0, 3).map((c) => c.spoolId)).toEqual([a.spoolId, a.spoolId, a.spoolId]);
  expect(port.writesFor('system').filter((w) => w.event === 'FAILURE').map((w) => w.code)).toEqual([code, code]);
  expect(r.sealer.state).toBe('RUNNING');
});

test('LEDGER_CLOCK_REGRESSION twice then success: FAILURE recorded, the line sealed once, never HALTED', async () => {
  const port = new FakePort();
  port.appendScript = [dbError.clockRegression(), dbError.clockRegression()];
  const r = await rig({ port });
  await r.writer.seal(rec(1));
  await until(() => port.order.length === 1, 5000, 'sealed');
  expect(port.writesFor('system').filter((w) => w.code === 'LEDGER_CLOCK_REGRESSION')).toHaveLength(2);
  expect(port.sealed.size).toBe(1);
  expect(r.sealer.state).toBe('RUNNING');
});

test('LEDGER_STATUS_NOT_OWNER on the start row halts at once; nothing is appended and the foreign row is never written', async () => {
  const port = new FakePort();
  port.foreign.add('system');
  const r = await rig({ port, start: false });
  await expect(r.sealer.start()).rejects.toThrow(/LEDGER_STATUS_NOT_OWNER/);
  expect(r.sealer.state).toBe('HALTED');
  expect(port.appendCalls).toEqual([]);
  expect(port.writesFor('system')).toEqual([]);
});

test('LEDGER_STATUS_NOT_OWNER from an append halts without a retry', async () => {
  const port = new FakePort();
  port.foreign.add(A);
  const r = await rig({ port });
  await r.writer.seal(rec(1, A));
  await until(() => r.sealer.state === 'HALTED', 5000, 'HALTED');
  expect(r.sealer.haltCode).toBe('LEDGER_STATUS_NOT_OWNER');
  expect(port.appendCalls).toHaveLength(1);
  expect(port.writesFor(A)).toEqual([]);
});

test('oldest_unsealed_at is the first-seen pass time of the chain\'s next unsealed line; a backlog keeps the old time', async () => {
  const port = new FakePort();
  port.appendScript = [dbError.lockTimeout(), dbError.lockTimeout(), dbError.lockTimeout()];
  const r = await rig({ port, passIntervalMs: 30 });
  await r.writer.seal(rec(1, A));
  await until(() => port.appendCalls.length >= 1, 5000, 'first attempt');
  const failure = port.writesFor(A).find((w) => w.event === 'FAILURE');
  const firstSeen = failure?.oldest;
  expect(firstSeen).toMatch(/Z$/);
  await r.writer.seal(rec(2, A));
  await until(() => port.order.length === 2, 8000, 'both sealed');
  // Every write while line 1 was unsealed carried line 1's first-seen time.
  const whileBacklog = port.writesFor(A).filter((w) => w.event !== 'SUCCESS' && w.oldest !== null);
  expect(new Set(whileBacklog.map((w) => w.oldest))).toEqual(new Set([firstSeen]));
  // The append of line 1 passed line 2's first-seen time; line 2's append passed null.
  const calls = port.appendCalls.filter((c) => port.sealed.has(c.spoolId));
  expect(calls.at(-1)?.oldest).toBeNull();
  expect(port.writesFor(A).at(-1)?.oldest).toBeNull();
});

test('a back-off on an account chain (16 x the interval) keeps SEEN on system at every pass interval', async () => {
  const port = new FakePort();
  port.appendScript = Array.from({ length: 20 }, () => dbError.lockTimeout());
  const r = await rig({ port, passIntervalMs: 20 });
  await r.writer.seal(rec(1, A));
  await until(() => port.appendCalls.length >= 5, 8000, 'five attempts (the back-off grows to 16 x)');
  // The back-offs before the fifth attempt sum to (1 + 2 + 4 + 8) x 20 ms = 300 ms, about
  // fifteen pass intervals: system was refreshed through them, not once per attempt.
  const sys = port.writesFor('system').filter((w) => w.event === 'SEEN');
  expect(sys.length).toBeGreaterThanOrEqual(10);
  expect(r.sealer.state).toBe('RUNNING');
});

test('ownedRows naming an account chain outside chains and the spool gets SEEN every pass', async () => {
  const port = new FakePort();
  port.ownedRowsValue = [{ chainId: B, oldestUnsealedAt: null }];
  const r = await rig({ port });
  await until(() => port.writesFor(B).length >= 3, 5000, 'B rows');
  expect(port.writesFor(B).every((w) => w.event === 'SEEN')).toBe(true);
  void r;
});

test('a restart with a stored oldest_unsealed_at and a backlog never writes a later value', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-sealer-'));
  const port = new FakePort();
  const stored = '2026-12-09T23:00:00.000000Z';
  port.ownedRowsValue = [{ chainId: A, oldestUnsealedAt: stored }];
  port.appendScript = Array.from({ length: 50 }, () => dbError.revoked());
  const first = await rig({ port, root, start: false });
  await first.writer.seal(rec(1, A));
  await first.sealer.start();
  await until(() => port.writesFor(A).length >= 3, 5000, 'A writes');
  expect(port.writesFor(A).every((w) => w.oldest === stored)).toBe(true);
});

test('spool UNWRITABLE: every owned row ends each write with FAILURE LEDGER_SPOOL_UNWRITABLE, the append included; OK restores SEEN', async () => {
  const port = new FakePort();
  const r = await rig({ port, chains: [B] });
  r.sealer.reportSpoolHealth({ state: 'UNWRITABLE', code: 'LEDGER_SPOOL_UNWRITABLE' });
  await r.writer.seal(rec(1, A));
  await until(() => port.order.length === 1, 5000, 'sealed');
  expect(port.appendCalls.at(-1)?.spoolFailure).toBe(true);
  await until(() => ['system', A, B].every((c) => port.writesFor(c).at(-1)?.code === 'LEDGER_SPOOL_UNWRITABLE'), 5000, 'FAILURE rows');
  r.sealer.reportSpoolHealth({ state: 'OK' });
  const mark = port.writes.length;
  await until(() => ['system', A, B].every((c) => port.writes.slice(mark).some((w) => w.chainId === c && w.event === 'SEEN')), 5000, 'SEEN again');
});

test('a backlog pass longer than the interval writes SEEN between appends', async () => {
  const port = new FakePort();
  let n = 0;
  port.appendGate = async () => {
    n++;
    await new Promise((res) => setTimeout(res, 15));
  };
  const r = await rig({ port, passIntervalMs: 20, start: false });
  for (let i = 0; i < 12; i++) await r.writer.seal(rec(i));
  await r.sealer.start();
  await until(() => port.order.length === 12, 8000, 'backlog sealed');
  const firstSuccess = port.writes.findIndex((w) => w.event === 'SUCCESS');
  const lastSuccess = port.writes.map((w) => w.event).lastIndexOf('SUCCESS');
  const between = port.writes.slice(firstSuccess, lastSuccess).filter((w) => w.event === 'SEEN');
  expect(between.length).toBeGreaterThan(0);
  expect(n).toBe(12);
});

test('a closed file is deleted only once countSealed equals its lines, and then the directory is fsynced', async () => {
  const port = new FakePort();
  const r = await rig({ port });
  await r.writer.seal(rec(1));
  await until(() => port.order.length === 1, 5000, 'sealed');
  await r.writer.close(); // the owner is gone: its last file is closed
  // The file leaves the directory at the unlink; the directory fsync follows it.
  const unlinkThenSync = () => {
    const u = r.fs.calls.findIndex((c) => c.startsWith('unlink worker-paper.'));
    return u >= 0 && r.fs.calls.slice(u + 1).some((c) => c.startsWith('fsyncdir'));
  };
  await until(unlinkThenSync, 5000, 'unlink, then the directory fsync');
  expect(readdirSync(r.dir).some((n) => n.endsWith('.jsonl'))).toBe(false);
  expect(port.order).toHaveLength(1);
});

test('stop() waits for the append in flight and writes nothing after it', async () => {
  const port = new FakePort();
  let release!: () => void;
  port.appendGate = () => new Promise<void>((res) => (release = res));
  const r = await rig({ port });
  await r.writer.seal(rec(1));
  await r.writer.seal(rec(2));
  await until(() => port.appendCalls.length === 1, 5000, 'append in flight');
  const stopped = r.sealer.stop();
  await new Promise((res) => setTimeout(res, 30));
  expect(r.sealer.state).toBe('STOPPING');
  release();
  await stopped;
  const after = port.writes.length;
  await new Promise((res) => setTimeout(res, 80));
  expect(port.writes.length).toBe(after);
  expect(port.order).toHaveLength(1);
  expect(r.sealer.state).toBe('STOPPED');
});
