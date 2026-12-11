// Spec 2.4.2 and 2.11: every committed spool-line vector classifies as recorded; the
// payload text inside a line is byte-identical to the prepared text.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import { systemChain } from '../chain-id.ts';
import { prepareRecord } from '../record.ts';
import { LEDGER_RECORD_TYPES } from '../record-types.ts';
import { decodeSpoolLine, encodeSpoolLine, type SpoolContext } from './line.ts';

interface Vectors {
  reader_context: SpoolContext;
  valid: { name: string; line: string; line_hash: string }[];
  reader: { name: string; text: string; expect: string; code?: string }[];
}
const v = JSON.parse(readFileSync(join(REPO_ROOT, 'evals/ledger/spool-line-v1.json'), 'utf8')) as Vectors;
const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'utf8'));

test.each(v.valid.map((c) => [c.name, c] as const))('valid line decodes: %s', (_n, c) => {
  expect(c.line.endsWith('\n')).toBe(true);
  const ctx = JSON.parse(c.line) as { process: string; binding: 'paper' | 'live'; database: string };
  const d = decodeSpoolLine(bytes(c.line.slice(0, -1)), { process: ctx.process, binding: ctx.binding, database: ctx.database }, LEDGER_RECORD_TYPES);
  expect(d.kind).toBe('OK');
  if (d.kind === 'OK') expect(d.line.lineHash).toBe(c.line_hash);
});

test.each(v.reader.map((c) => [c.name, c] as const))('reader case: %s', (_n, c) => {
  const first = c.text.includes('\n') ? c.text.slice(0, c.text.indexOf('\n')) : null;
  const d = first === null ? null : decodeSpoolLine(bytes(first), v.reader_context, LEDGER_RECORD_TYPES);
  switch (c.expect) {
    case 'OK':
      expect(d?.kind).toBe('OK');
      break;
    case 'TORN':
      // No newline, or failing checks 1-3 (the reader cuts such a tail of a closed file).
      expect(d === null || (d.kind === 'CORRUPT' && d.step <= 3)).toBe(true);
      break;
    case 'CORRUPT':
      expect(d?.kind).toBe('CORRUPT');
      break;
    default:
      expect(d?.kind).toBe(c.expect);
  }
});

test('encode then decode round-trips, and the payload text in the line is the prepared text', () => {
  const ctx: SpoolContext = { process: 'worker-paper', binding: 'paper', database: 'granivan_paper' };
  const prepared = prepareRecord(
    { chainId: systemChain, type: 'ledger-synthetic', schemaVersion: 1, payload: { kind: 'SYNTHETIC', note: 'é 中 😀 \u0000', n: null }, payloadRefs: [] },
    LEDGER_RECORD_TYPES,
  );
  const { bytes: b, line } = encodeSpoolLine(prepared, '00000000-0000-4000-8000-000000000999', ctx);
  const d = decodeSpoolLine(b.subarray(0, b.length - 1), ctx, LEDGER_RECORD_TYPES);
  expect(d).toEqual({ kind: 'OK', line });
  if (d.kind === 'OK') expect(d.line.payloadText).toBe(prepared.payloadText);
});
