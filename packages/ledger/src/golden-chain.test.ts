// Step 0d2, spec 2.6: the golden chain (evals/ledger/chain-v1.jsonl, written by a stdlib-only
// script that imports neither language's ledger) gives its 20 recorded hashes through the
// TypeScript recordHash, and the TypeScript verifier passes it. The Python twin
// (py/core/tests/ledger/test_golden_chain.py) and the SQL function
// (tests/db/golden-chain-sql.test.ts) give the same 20 values.
import { recordHash } from './hash.ts';
import { memoryChainSource } from './testing/chain-fixtures.ts';
import { GOLDEN, goldenStoredRows } from './testing/golden-chain.ts';
import { verifyChain } from './verify/verify.ts';

test('the file holds 20 linked records on system', () => {
  expect(GOLDEN).toHaveLength(20);
  expect(GOLDEN.map((r) => r.seq)).toEqual(Array.from({ length: 20 }, (_, i) => String(i + 1)));
  for (const r of GOLDEN) expect(r.chain_id).toBe('system');
});

test.each(GOLDEN.map((r) => [r.seq, r] as const))('seq %s: the TypeScript hash is the recorded one', (_seq, r) => {
  expect(
    recordHash({
      chainId: r.chain_id,
      seq: BigInt(r.seq),
      prevHash: r.prev_hash,
      type: r.type,
      schemaVersion: Number(r.schema_version),
      payload: r.payload,
      payloadRefs: r.payload_refs,
      writtenAt: r.written_at,
      spoolId: r.spool_id,
    }),
  ).toBe(r.record_hash);
});

test('the TypeScript verifier passes the golden chain', async () => {
  const { source } = memoryChainSource({ system: goldenStoredRows() });
  expect(await verifyChain(source, 'system')).toEqual({ ok: true, chainId: 'system', records: 20n, lastHash: GOLDEN[19]?.record_hash });
});
