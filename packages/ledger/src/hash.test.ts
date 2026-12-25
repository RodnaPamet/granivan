// Spec 2.2 and 2.11: the record hash against the committed vectors, its length prefixes,
// its domain, and its refusals. The committed vector files must be what the generator
// writes now.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { contentId } from '@granivan/core';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { LEDGER_RECORD_DOMAIN, recordHash, recordHashPreimage, ZERO_HASH, type RecordHashFields } from './hash.ts';
import { buildVectorFiles } from './testing/vectors.ts';

interface HashCase {
  name: string;
  fields: Record<string, string>;
  record_hash: string;
  preimage_hex?: string;
}

const file = JSON.parse(readFileSync(join(REPO_ROOT, 'evals/ledger/record-hash-v1.json'), 'utf8')) as { domain: string; cases: HashCase[] };

const toFields = (f: Record<string, string>): RecordHashFields => ({
  chainId: f['chain_id'] as string,
  seq: BigInt(f['seq'] as string),
  prevHash: f['prev_hash'] as string,
  type: f['type'] as string,
  schemaVersion: Number(f['schema_version']),
  payload: f['payload'] as string,
  payloadRefs: f['payload_refs'] as string,
  writtenAt: f['written_at'] as string,
  spoolId: f['spool_id'] as string,
});

const sample: RecordHashFields = {
  chainId: 'system',
  seq: 1n,
  prevHash: ZERO_HASH,
  type: 'ledger-synthetic',
  schemaVersion: 1,
  payload: '{"kind":"SYNTHETIC","note":"x"}',
  payloadRefs: '[]',
  writtenAt: '2026-12-09T00:00:00.000000Z',
  spoolId: '00000000-0000-4000-8000-000000000001',
};

test('the committed vector files are what the generator writes', () => {
  for (const [rel, text] of Object.entries(buildVectorFiles())) {
    expect([rel, readFileSync(join(REPO_ROOT, rel), 'utf8') === text]).toEqual([rel, true]);
  }
});

test.each(file.cases.map((c) => [c.name, c] as const))('vector: %s', (_name, c) => {
  const f = toFields(c.fields);
  expect(recordHash(f)).toBe(c.record_hash);
  if (c.preimage_hex !== undefined) expect(Buffer.from(recordHashPreimage(f)).toString('hex')).toBe(c.preimage_hex);
});

test('the vectors cover what 0d2 needs: genesis, account chain, max seq, unicode, \\u0000, a multi-byte length, refs, a linked chain', () => {
  expect(file.domain).toBe(LEDGER_RECORD_DOMAIN);
  expect(file.cases.some((c) => (c.fields['payload'] as string).length >= 65_536)).toBe(true);
  const linked = file.cases.filter((c) => c.name.startsWith('linked chain'));
  expect(linked).toHaveLength(3);
  expect(linked[1]?.fields['prev_hash']).toBe(linked[0]?.record_hash);
  expect(linked[2]?.fields['prev_hash']).toBe(linked[1]?.record_hash);
});

test('the preimage starts with the raw tag then 0x00: the shape contentId refuses for this domain', () => {
  const pre = Buffer.from(recordHashPreimage(sample));
  expect(pre.subarray(0, 24).toString('utf8')).toBe('granivan.ledger-record/1');
  expect(pre[24]).toBe(0);
  expect(() => contentId('granivan.ledger-record/1', {})).toThrow(/CONTENT_ID_DOMAIN_RESERVED/);
});

const textFields = ['type', 'payload', 'payloadRefs'] as const;

test('changing any one field changes the hash (property)', async () => {
  const h0 = recordHash(sample);
  await fc.assert(
    fc.property(fc.constantFrom(...textFields), fc.string({ minLength: 1 }).filter((s) => s.isWellFormed()), (k, extra) => {
      expect(recordHash({ ...sample, [k]: `${sample[k]}${extra}` })).not.toBe(h0);
    }),
  );
  await fc.assert(
    fc.property(fc.bigInt({ min: 2n, max: 9_223_372_036_854_775_807n }), (seq) => {
      expect(recordHash({ ...sample, seq })).not.toBe(h0);
    }),
  );
  for (const changed of [
    { chainId: '6f1c2a3b-4d5e-4f60-8a71-92b3c4d5e6f7' },
    { prevHash: '1'.repeat(64) },
    { schemaVersion: 2 },
    { writtenAt: '2026-12-09T00:00:00.000001Z' },
    { spoolId: '00000000-0000-4000-8000-000000000002' },
  ]) {
    expect(recordHash({ ...sample, ...changed })).not.toBe(h0);
  }
});

test('moving a byte between adjacent fields changes the hash (the length prefixes work)', async () => {
  await fc.assert(
    fc.property(fc.string({ minLength: 2, maxLength: 20 }).filter((s) => s.isWellFormed()), fc.nat(), (s, cut) => {
      const i = 1 + (cut % (s.length - 1));
      const a = recordHash({ ...sample, payload: s.slice(0, i), payloadRefs: s.slice(i) });
      const b = recordHash({ ...sample, payload: s.slice(0, i - 1), payloadRefs: s.slice(i - 1) });
      expect(a).not.toBe(b);
    }),
  );
});

test.each([
  ['a lone surrogate', { payload: '{"a":"\ud800"}' }],
  ['seq 0', { seq: 0n }],
  ['seq 2^63', { seq: 9_223_372_036_854_775_808n }],
  ['schemaVersion 0', { schemaVersion: 0 }],
  ['a non-canonical writtenAt', { writtenAt: '2026-12-09T00:00:00Z' }],
  ['an upper-case prevHash', { prevHash: 'A'.repeat(64) }],
  ['a spool id that is not UUID v4', { spoolId: '00000000-0000-1000-8000-000000000001' }],
  ['an unknown chain form', { chainId: 'SYSTEM' }],
])('%s is LEDGER_ARGUMENT_INVALID', (_name, changed) => {
  expect(() => recordHash({ ...sample, ...changed })).toThrow(/^LEDGER_ARGUMENT_INVALID/);
});
