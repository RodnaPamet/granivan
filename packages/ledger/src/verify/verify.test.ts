// Spec 2.7: the verifier over in-memory chains from chain-fixtures. Each tamper gives its
// first {seq, code} in the fixed order; pages are bounded; an empty chain verifies.
import {
  appendWrongPrev,
  buildChain,
  deleteRow,
  editAndRehash,
  editField,
  editPayload,
  editWrittenAtAndRehash,
  genesisNotZero,
  memoryChainSource,
  nonCanonicalRefsTail,
  nonCanonicalTail,
  rewrittenLastWrittenAt,
  swapSeq,
  tailRewritten,
  truncateTail,
} from '../testing/chain-fixtures.ts';
import { verifyChain, verifyChainWithTail } from './verify.ts';

const CHAIN = 'system';
const rows = buildChain({ chainId: CHAIN, count: 10, seed: 'verify-unit' });

test('a built chain verifies', async () => {
  const { source } = memoryChainSource({ [CHAIN]: rows });
  expect(await verifyChain(source, CHAIN)).toEqual({ ok: true, chainId: CHAIN, records: 10n, lastHash: rows[9]?.recordHash });
});

test.each([
  ['editPayload', editPayload(CHAIN, rows, 4)],
  ['deleteRow', deleteRow(CHAIN, rows, 5)],
  ['swapSeq', swapSeq(CHAIN, rows, 3)],
  ['editAndRehash', editAndRehash(CHAIN, rows, 6)],
  ['nonCanonicalTail', nonCanonicalTail(CHAIN, rows, 7)],
  ['editField prevHash', editField(CHAIN, rows, 5, 'prevHash')],
  ['editField recordHash', editField(CHAIN, rows, 5, 'recordHash')],
  ['editField type', editField(CHAIN, rows, 5, 'type')],
  ['editField schemaVersion', editField(CHAIN, rows, 5, 'schemaVersion')],
  ['editField payloadRefs', editField(CHAIN, rows, 5, 'payloadRefs')],
  ['editField writtenAt', editField(CHAIN, rows, 5, 'writtenAt')],
  ['editField spoolId', editField(CHAIN, rows, 5, 'spoolId')],
  ['editWrittenAtAndRehash', editWrittenAtAndRehash(CHAIN, rows, 8)],
  ['appendWrongPrev', appendWrongPrev(CHAIN, rows)],
  ['nonCanonicalRefsTail', nonCanonicalRefsTail(CHAIN, rows, 3)],
  ['genesisNotZero', genesisNotZero(CHAIN, rows)],
])('%s gives its expected first break', async (_name, t) => {
  const { source } = memoryChainSource({ [CHAIN]: t.rows });
  const r = await verifyChain(source, CHAIN);
  expect(r.ok).toBe(false);
  if (!r.ok) expect({ seq: r.seq, code: r.code }).toEqual(t.expected);
});

test('the checks run in the fixed order: seq before link before hash before canonical', async () => {
  // A row that fails all four at once is reported as a seq gap.
  const bad = [...rows];
  bad[4] = { ...(bad[4] as (typeof rows)[number]), seq: '6', prevHash: '1'.repeat(64), payload: '{"b":1, "a":2}' };
  const { source } = memoryChainSource({ [CHAIN]: bad.filter((_, i) => i !== 5) });
  const r = await verifyChain(source, CHAIN);
  expect(r.ok ? null : r.code).toBe('LEDGER_SEQ_GAP');
  // Link and hash both wrong: the link is reported.
  const linkAndHash = [...rows];
  linkAndHash[2] = { ...(linkAndHash[2] as (typeof rows)[number]), prevHash: '2'.repeat(64) };
  const r2 = await verifyChain(memoryChainSource({ [CHAIN]: linkAndHash }).source, CHAIN);
  expect(r2.ok ? null : [r2.seq, r2.code]).toEqual([3n, 'LEDGER_PREV_HASH_MISMATCH']);
});

test('with pageSize 3 over 10 rows the source never hands out more than 3 rows at once', async () => {
  const m = memoryChainSource({ [CHAIN]: rows });
  expect((await verifyChain(m.source, CHAIN, 3)).ok).toBe(true);
  expect(m.maxRowsPerCall()).toBe(3);
});

test('an empty chain verifies with 0 records; rows appended after maxSeq is read are ignored', async () => {
  const { source } = memoryChainSource({});
  expect(await verifyChain(source, CHAIN)).toEqual({ ok: true, chainId: CHAIN, records: 0n, lastHash: null });
  const m = memoryChainSource({ [CHAIN]: rows });
  const growing = { ...m.source, maxSeq: async () => 7n };
  expect(await verifyChain(growing, CHAIN, 4)).toEqual({ ok: true, chainId: CHAIN, records: 7n, lastHash: rows[6]?.recordHash });
});

test('the verifier\'s source has no way to read vendor_blob: three methods, none of them blobs', () => {
  const { source } = memoryChainSource({});
  expect(Object.keys(source).sort()).toEqual(['maxSeq', 'nextChains', 'readPage']);
});

test('the tail cross-check reports TAIL_BELOW_STATUS when a sealer recorded a seq beyond the end', async () => {
  const { source } = memoryChainSource({ [CHAIN]: rows.slice(0, 9) });
  const r = await verifyChainWithTail(source, { maxSealedSeq: async () => 10n }, CHAIN);
  expect(r.ok ? null : [r.seq, r.code, r.detail.startsWith('TAIL_BELOW_STATUS')]).toEqual([10n, 'LEDGER_SEQ_GAP', true]);
  expect((await verifyChainWithTail(source, { maxSealedSeq: async () => 9n }, CHAIN)).ok).toBe(true);
  expect((await verifyChainWithTail(source, { maxSealedSeq: async () => null }, CHAIN)).ok).toBe(true);
});

test('a truncated tail: verifyChain passes it, verifyChainWithTail reports it against the status seq (Step 0H-review)', async () => {
  for (const count of [1, 4, 10]) {
    const t = truncateTail(CHAIN, rows, count);
    const { source } = memoryChainSource({ [CHAIN]: t.rows });
    expect((await verifyChain(source, CHAIN)).ok).toBe(true);
    const r = await verifyChainWithTail(source, { maxSealedSeq: async () => t.sealedSeq }, CHAIN);
    expect(r.ok ? null : [r.seq, r.code, t.expected.detail.test(r.detail)]).toEqual([t.expected.seq, t.expected.code, true]);
  }
});

test('residual (OD-19): a rewritten tail and a rehashed last written_at pass even the tail cross-check', async () => {
  for (const chain of [tailRewritten(CHAIN, rows, 7), rewrittenLastWrittenAt(CHAIN, rows)]) {
    expect(chain).toHaveLength(rows.length);
    expect(chain).not.toEqual(rows);
    const r = await verifyChainWithTail(memoryChainSource({ [CHAIN]: chain }).source, { maxSealedSeq: async () => 10n }, CHAIN);
    expect(r.ok).toBe(true);
  }
});

test('editWrittenAtAndRehash refuses the last row, which has no successor to break', () => {
  expect(() => editWrittenAtAndRehash(CHAIN, rows, 10)).toThrow(RangeError);
});

test('unhashable stored fields are a hash mismatch, never a pass (Step 0H-review)', async () => {
  const bad = [...rows];
  bad[0] = { ...(bad[0] as (typeof rows)[number]), spoolId: 'not-a-uuid' };
  const r = await verifyChain(memoryChainSource({ [CHAIN]: bad }).source, CHAIN);
  expect(r.ok ? null : [r.seq, r.code]).toEqual([1n, 'LEDGER_HASH_MISMATCH']);
  const beyond = [...rows];
  beyond[1] = { ...(beyond[1] as (typeof rows)[number]), writtenAtMicros: (10n ** 20n).toString() };
  const r2 = await verifyChain(memoryChainSource({ [CHAIN]: beyond }).source, CHAIN);
  expect(r2.ok ? null : [r2.seq, r2.code]).toEqual([2n, 'LEDGER_HASH_MISMATCH']);
});

test('pages that end below maxSeq are a seq gap at the first missing seq (Step 0H-review)', async () => {
  const { source } = memoryChainSource({ [CHAIN]: rows.slice(0, 8) });
  const cut = { ...source, maxSeq: async () => 10n };
  const r = await verifyChain(cut, CHAIN, 3);
  expect(r.ok ? null : [r.seq, r.code]).toEqual([9n, 'LEDGER_SEQ_GAP']);
});
