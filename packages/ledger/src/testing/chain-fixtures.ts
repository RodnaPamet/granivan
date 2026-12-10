// Deterministic chains and their tampered variants (Step 0d, spec 2.11 item 7), for the
// verifier's unit tests, the tamper database tests (which insert these rows as the
// superuser) and Step 0d2's cross-language test. Each tamper builder returns the rows and
// the first {seq, code} the verifier must report, in the fixed check order.
import { createHash } from 'node:crypto';
import { Instant, canonicalJsonText } from '@granivan/core';
import { recordHash, ZERO_HASH } from '../hash.ts';
import type { ChainPageSource, StoredRecordRow, VerifyCode } from '../verify/verify.ts';

export interface Tampered {
  readonly rows: readonly StoredRecordRow[];
  readonly expected: { readonly seq: bigint; readonly code: VerifyCode };
}

const BASE = Instant.parse('2026-12-09T00:00:00.000000Z');

/** A UUID v4 drawn from SHA-256(seed, i): stable across runs and languages. */
export function fixtureUuid(seed: string, i: number): string {
  const h = createHash('sha256').update(`granivan.ledger-fixture/1\u0000${seed}\u0000${i}`, 'utf8').digest('hex');
  const variant = ((parseInt(h[16] as string, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function rehash(chainId: string, row: Omit<StoredRecordRow, 'recordHash'>): StoredRecordRow {
  const hash = recordHash({
    chainId,
    seq: BigInt(row.seq),
    prevHash: row.prevHash,
    type: row.type,
    schemaVersion: row.schemaVersion,
    payload: row.payload,
    payloadRefs: row.payloadRefs,
    writtenAt: Instant.fromEpochMicros(BigInt(row.writtenAtMicros)).toString(),
    spoolId: row.spoolId,
  });
  return { ...row, recordHash: hash };
}

/** Relinks and rehashes rows[from..] in place order (prev_hash of each = the previous hash). */
function rechain(chainId: string, rows: StoredRecordRow[], from: number): StoredRecordRow[] {
  for (let i = from; i < rows.length; i++) {
    const prev = i === 0 ? ZERO_HASH : (rows[i - 1] as StoredRecordRow).recordHash;
    rows[i] = rehash(chainId, { ...(rows[i] as StoredRecordRow), prevHash: prev });
  }
  return rows;
}

export function buildChain(o: { readonly chainId: string; readonly count: number; readonly seed: string }): StoredRecordRow[] {
  const rows: StoredRecordRow[] = [];
  for (let i = 1; i <= o.count; i++) {
    const refs = i % 3 === 0 ? canonicalJsonText([{ licence: 'IBKR', sha256: createHash('sha256').update(`${o.seed}:${i}`).digest('hex') }]) : '[]';
    rows.push({
      seq: String(i),
      prevHash: '',
      recordHash: '',
      type: 'ledger-synthetic',
      schemaVersion: 1,
      payload: canonicalJsonText({ kind: 'SYNTHETIC', note: `fixture ${o.seed} record ${i}`, n: i }),
      payloadRefs: refs,
      writtenAtMicros: BASE.plusMicros(BigInt(i) * 1_000_001n).epochMicros.toString(),
      spoolId: fixtureUuid(o.seed, i),
    });
  }
  return rechain(o.chainId, rows, 0);
}

const at = (rows: readonly StoredRecordRow[], seq: number): number => {
  const i = rows.findIndex((r) => r.seq === String(seq));
  if (i < 0) throw new RangeError(`no row at seq ${seq}`);
  return i;
};

/** A payload edited and its hash left alone. */
export function editPayload(chainId: string, rows: readonly StoredRecordRow[], seq: number): Tampered {
  void chainId;
  const out = [...rows];
  const i = at(out, seq);
  out[i] = { ...(out[i] as StoredRecordRow), payload: canonicalJsonText({ kind: 'SYNTHETIC', note: 'edited', n: seq }) };
  return { rows: out, expected: { seq: BigInt(seq), code: 'LEDGER_HASH_MISMATCH' } };
}

/** A middle row deleted: the next row's seq is not the expected one. */
export function deleteRow(chainId: string, rows: readonly StoredRecordRow[], seq: number): Tampered {
  void chainId;
  const out = rows.filter((r) => r.seq !== String(seq));
  return { rows: out, expected: { seq: BigInt(seq + 1), code: 'LEDGER_SEQ_GAP' } };
}

/** The seq values of two adjacent rows swapped: the row now at `seq` links to the wrong hash. */
export function swapSeq(chainId: string, rows: readonly StoredRecordRow[], seq: number): Tampered {
  void chainId;
  const out = [...rows];
  const i = at(out, seq);
  const j = at(out, seq + 1);
  const a = out[i] as StoredRecordRow;
  const b = out[j] as StoredRecordRow;
  out[i] = { ...b, seq: a.seq };
  out[j] = { ...a, seq: b.seq };
  return { rows: out, expected: { seq: BigInt(seq), code: 'LEDGER_PREV_HASH_MISMATCH' } };
}

/** A payload edited and its own hash recomputed: the next row's link breaks. */
export function editAndRehash(chainId: string, rows: readonly StoredRecordRow[], seq: number): Tampered {
  const out = [...rows];
  const i = at(out, seq);
  out[i] = rehash(chainId, { ...(out[i] as StoredRecordRow), payload: canonicalJsonText({ kind: 'SYNTHETIC', note: 'edited', n: seq }) });
  return { rows: out, expected: { seq: BigInt(seq + 1), code: 'LEDGER_PREV_HASH_MISMATCH' } };
}

/** A non-canonical payload with the whole tail rehashed: only the canonical check sees it. */
export function nonCanonicalTail(chainId: string, rows: readonly StoredRecordRow[], seq: number): Tampered {
  const out = [...rows];
  const i = at(out, seq);
  out[i] = { ...(out[i] as StoredRecordRow), payload: `{"note": "spaced", "kind": "SYNTHETIC"}` };
  rechain(chainId, out, i);
  return { rows: out, expected: { seq: BigInt(seq), code: 'LEDGER_PAYLOAD_NOT_CANONICAL' } };
}

/** An in-memory page source over rows, counting the rows it has handed out per call. */
export function memoryChainSource(byChain: Readonly<Record<string, readonly StoredRecordRow[]>>): {
  readonly source: ChainPageSource;
  readonly maxRowsPerCall: () => number;
} {
  let maxRows = 0;
  return {
    source: {
      async readPage(chainId, afterSeq, limit) {
        const rows = [...(byChain[chainId] ?? [])]
          .filter((r) => BigInt(r.seq) > afterSeq)
          .sort((a, b) => (BigInt(a.seq) < BigInt(b.seq) ? -1 : BigInt(a.seq) > BigInt(b.seq) ? 1 : 0))
          .slice(0, limit);
        maxRows = Math.max(maxRows, rows.length);
        return rows;
      },
      async maxSeq(chainId) {
        const rows = byChain[chainId] ?? [];
        return rows.length === 0 ? null : rows.map((r) => BigInt(r.seq)).reduce((a, b) => (a > b ? a : b));
      },
      async nextChains(after, limit) {
        return Object.keys(byChain)
          .filter((c) => (byChain[c]?.length ?? 0) > 0 && c > (after ?? ''))
          .sort()
          .slice(0, limit);
      },
    },
    maxRowsPerCall: () => maxRows,
  };
}
