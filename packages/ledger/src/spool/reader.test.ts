// Spec 2.4.3: torn tails, corrupt middles, CRLF, empty files.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemChain } from '../chain-id.ts';
import { prepareRecord } from '../record.ts';
import { LEDGER_RECORD_TYPES } from '../record-types.ts';
import { recordingFs } from '../testing/recording-fs.ts';
import { encodeSpoolLine, type SpoolContext } from './line.ts';
import { readSpoolFile } from './reader.ts';

const ctx: SpoolContext = { process: 'worker-paper', binding: 'paper', database: 'granivan_paper' };
const line = (n: number) =>
  Buffer.from(
    encodeSpoolLine(
      prepareRecord({ chainId: systemChain, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: `l${n}`, n }, payloadRefs: [] }, LEDGER_RECORD_TYPES),
      `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      ctx,
    ).bytes,
  ).toString('utf8');

function file(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-reader-'));
  const p = join(dir, 'worker-paper.0000000000000001.jsonl');
  writeFileSync(p, text);
  return p;
}

const read = (p: string, closed: boolean, from = 0, fs = recordingFs()) =>
  readSpoolFile(fs, p, { from, closed, ctx, registry: LEDGER_RECORD_TYPES });

test('a closed file with a torn tail is cut at the line start, fsynced after the truncate, and the event names the cut', async () => {
  const good = line(1) + line(2);
  const p = file(good + line(3).slice(0, 30));
  const fs = recordingFs();
  const r = await read(p, true, 0, fs);
  expect(r.lines.map((l) => l.line.spoolId.slice(-1))).toEqual(['1', '2']);
  expect(r.cut).toEqual({ type: 'spool.torn_tail_cut', file: p, offset: Buffer.byteLength(good), bytes: 30 });
  expect(readFileSync(p, 'utf8')).toBe(good);
  const t = fs.calls.findIndex((c) => c.startsWith('truncate'));
  expect(t).toBeGreaterThanOrEqual(0);
  expect(fs.calls[t + 1]).toMatch(/^fsync /);
});

test('a closed file whose last line has a bad hash is cut too', async () => {
  const bad = line(2).replace(/"line_hash":"[0-9a-f]{64}"/, `"line_hash":"${'0'.repeat(64)}"`);
  const p = file(line(1) + bad);
  const r = await read(p, true);
  expect(r.lines).toHaveLength(1);
  expect(r.cut?.bytes).toBe(Buffer.byteLength(bad));
});

test('the active file\'s partial tail is not cut and is read on the next pass', async () => {
  const p = file(line(1) + line(2).slice(0, 25));
  const r = await read(p, false);
  expect(r.lines).toHaveLength(1);
  expect(r.cut).toBeNull();
  writeFileSync(p, line(1) + line(2));
  const r2 = await read(p, false, r.cursor);
  expect(r2.lines.map((l) => l.line.spoolId.slice(-1))).toEqual(['2']);
});

test('a corrupt middle line stops with LEDGER_SPOOL_CORRUPT and returns nothing after it; the file is kept whole', async () => {
  const text = line(1) + line(2).replace('"binding":', '"binding": ') + line(3);
  const p = file(text);
  const r = await read(p, true);
  expect(r.lines).toHaveLength(1);
  expect(r.stop?.code).toBe('LEDGER_SPOOL_CORRUPT');
  expect(readFileSync(p, 'utf8')).toBe(text);
});

test('a CRLF line is corrupt; an empty file has no lines', async () => {
  const r = await read(file(line(1).replace(/\n$/, '\r\n') + line(2)), true);
  expect(r.stop?.code).toBe('LEDGER_SPOOL_CORRUPT');
  const e = await read(file(''), true);
  expect([e.lines, e.stop, e.cut]).toEqual([[], null, null]);
});

test('a line of another process or binding stops with its own code', async () => {
  const other = Buffer.from(
    encodeSpoolLine(
      prepareRecord({ chainId: systemChain, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: 'x', n: null }, payloadRefs: [] }, LEDGER_RECORD_TYPES),
      '00000000-0000-4000-8000-000000000077',
      { process: 'worker-paper', binding: 'live', database: 'granivan_live' },
    ).bytes,
  ).toString('utf8');
  expect((await read(file(line(1) + other), true)).stop?.code).toBe('LEDGER_SPOOL_BINDING_MISMATCH');
});
