// Spec 2.4.4: no acknowledgement before fsync, the directory fsync of a new file, the
// open flags, every failure refusing the whole flush, rotation, group commit order, unsafe
// directories, and the health reports the sealer reads.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemChain } from '../chain-id.ts';
import { LEDGER_RECORD_TYPES } from '../record-types.ts';
import { ioError, recordingFs, type RecordingFs } from '../testing/recording-fs.ts';
import { SPOOL_FLAGS } from './fs.ts';
import { openSpool, type SpoolHealth, type SpoolOptions } from './writer.ts';

const rec = (n: number) => ({ chainId: systemChain, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: `r${n}`, n }, payloadRefs: [] });

function setup(extra: Partial<SpoolOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ledger-writer-'));
  const fs = recordingFs();
  const health: SpoolHealth[] = [];
  const opts: SpoolOptions = {
    spoolRoot: root,
    binding: 'paper',
    database: 'granivan_paper',
    processName: 'worker-paper',
    registry: LEDGER_RECORD_TYPES,
    fs,
    onSpoolHealth: (h) => health.push(h),
    ...extra,
  };
  return { root, fs, health, opts, dir: join(root, 'paper', 'worker-paper') };
}

const spoolFiles = (dir: string) => readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort();

test('seal stays pending after write and resolves only after fsync returns; a new file\'s directory fsync comes first', async () => {
  const { fs, opts } = setup();
  const w = await openSpool(opts);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let resolved = false;
  fs.hooks.afterWrite = async () => {
    await new Promise((r) => setTimeout(r, 20));
    expect(resolved).toBe(false);
  };
  fs.hooks.beforeFsync = () => gate;
  const p = w.seal(rec(1)).then((a) => {
    resolved = true;
    return a;
  });
  await new Promise((r) => setTimeout(r, 50));
  expect(resolved).toBe(false);
  release();
  const a = await p;
  expect(a.fileSeq).toBe(1n);
  const created = fs.calls.findIndex((c) => c.startsWith('open worker-paper.0000000000000001.jsonl'));
  const dirSync = fs.calls.findIndex((c, i) => i > created && c.startsWith('fsyncdir'));
  const firstWrite = fs.calls.findIndex((c) => c.startsWith('write worker-paper'));
  expect(created).toBeGreaterThanOrEqual(0);
  expect(dirSync).toBeGreaterThan(created);
  expect(firstWrite).toBeGreaterThan(dirSync);
  await w.close();
});

test('spool files are opened O_WRONLY|O_CREAT|O_EXCL|O_APPEND|O_NOFOLLOW with mode 0600', async () => {
  const { fs, opts, dir } = setup();
  const w = await openSpool(opts);
  await w.seal(rec(1));
  expect(fs.calls.find((c) => c.startsWith('open worker-paper.'))).toBe(`open worker-paper.0000000000000001.jsonl flags=${SPOOL_FLAGS.create} mode=600`);
  expect(readdirSync(dir).some((n) => n.startsWith('lock.owner.'))).toBe(true);
  await w.close();
  expect(readdirSync(dir).some((n) => n.startsWith('lock.'))).toBe(false);
});

test.each([
  ['fsync fails', (fs: RecordingFs) => (fs.hooks.beforeFsync = ({ file }) => { if (file.endsWith('.jsonl')) throw ioError('EIO'); })],
  ['a short write', (fs: RecordingFs) => (fs.hooks.beforeWrite = () => 3)],
  ['ENOSPC on write', (fs: RecordingFs) => (fs.hooks.beforeWrite = () => { throw ioError('ENOSPC'); })],
  ['EIO on write', (fs: RecordingFs) => (fs.hooks.beforeWrite = () => { throw ioError('EIO'); })],
])('%s: every line of the flush is refused LEDGER_SPOOL_UNWRITABLE; the next seal uses fileSeq + 1', async (_n, inject) => {
  const { fs, opts, dir, health } = setup();
  const w = await openSpool(opts);
  await w.seal(rec(0));
  inject(fs);
  const results = await Promise.allSettled([w.seal(rec(1)), w.seal(rec(2)), w.seal(rec(3))]);
  for (const r of results) {
    expect(r.status).toBe('rejected');
    if (r.status === 'rejected') {
      expect((r.reason as { code: string }).code).toBe('LEDGER_SPOOL_UNWRITABLE');
      expect((r.reason as { spoolId: string }).spoolId).toMatch(/^[0-9a-f-]{36}$/);
    }
  }
  expect(health).toEqual([{ state: 'UNWRITABLE', code: 'LEDGER_SPOOL_UNWRITABLE' }]);
  fs.hooks = {};
  const a = await w.seal(rec(4));
  expect(a.fileSeq).toBe(2n);
  expect(health).toEqual([{ state: 'UNWRITABLE', code: 'LEDGER_SPOOL_UNWRITABLE' }, { state: 'OK' }]);
  expect(spoolFiles(dir)).toEqual(['worker-paper.0000000000000001.jsonl', 'worker-paper.0000000000000002.jsonl']);
  await w.close();
});

test('rotation by bytes and by lines creates fileSeq + 1 (created, fsynced, directory fsynced)', async () => {
  const byLines = setup({ rotateAt: { bytes: 1e9, lines: 2 } });
  const w = await openSpool(byLines.opts);
  for (let i = 0; i < 5; i++) await w.seal(rec(i));
  expect(spoolFiles(byLines.dir)).toHaveLength(3);
  await w.close();
  const byBytes = setup({ rotateAt: { bytes: 10, lines: 1e9 } });
  const w2 = await openSpool(byBytes.opts);
  for (let i = 0; i < 3; i++) await w2.seal(rec(i));
  expect(spoolFiles(byBytes.dir)).toHaveLength(3);
  await w2.close();
});

test('group commit keeps the queue order, with one fsync for the batch', async () => {
  const { fs, opts, dir } = setup();
  const w = await openSpool(opts);
  await w.seal(rec(0));
  const before = fs.calls.filter((c) => c.startsWith('fsync worker')).length;
  const accepted = await Promise.all([1, 2, 3, 4, 5].map((n) => w.seal(rec(n))));
  const notes = readFileSync(join(dir, 'worker-paper.0000000000000001.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => (JSON.parse(JSON.parse(l).payload) as { n: number }).n);
  expect(notes).toEqual([0, 1, 2, 3, 4, 5]);
  expect(accepted.map((a) => a.fileSeq)).toEqual([1n, 1n, 1n, 1n, 1n]);
  expect(fs.calls.filter((c) => c.startsWith('fsync worker')).length - before).toBeLessThanOrEqual(2);
  await w.close();
});

test('a symlinked or 0755 directory is LEDGER_SPOOL_DIR_UNSAFE; after close, seal refuses CLOSED', async () => {
  const a = setup();
  mkdirSync(join(a.root, 'paper'), { mode: 0o700 });
  mkdirSync(join(a.root, 'elsewhere'), { mode: 0o700 });
  symlinkSync(join(a.root, 'elsewhere'), join(a.root, 'paper', 'worker-paper'));
  await expect(openSpool(a.opts)).rejects.toThrow(/^LEDGER_SPOOL_DIR_UNSAFE/);
  const b = setup();
  mkdirSync(join(b.root, 'paper'), { mode: 0o700 });
  mkdirSync(join(b.root, 'paper', 'worker-paper'));
  chmodSync(join(b.root, 'paper', 'worker-paper'), 0o755);
  await expect(openSpool(b.opts)).rejects.toThrow(/^LEDGER_SPOOL_DIR_UNSAFE/);
  const c = setup();
  const w = await openSpool(c.opts);
  await w.close();
  await expect(w.seal(rec(1))).rejects.toThrow(/^LEDGER_SPOOL_UNWRITABLE: CLOSED/);
});

test('a second owner of the same directory refuses while the first is open; a new owner opens max + 1', async () => {
  const { opts, dir } = setup();
  const w = await openSpool(opts);
  await w.seal(rec(1));
  await expect(openSpool(opts)).rejects.toThrow(/^LEDGER_SPOOL_LOCKED/);
  await w.close();
  const w2 = await openSpool(opts);
  expect((await w2.seal(rec(2))).fileSeq).toBe(2n);
  expect(spoolFiles(dir)).toHaveLength(2);
  await w2.close();
});
