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

/** Non-canonical payload_refs with the whole tail rehashed: only the refs check sees it (Step 0H-review). */
export function nonCanonicalRefsTail(chainId: string, rows: readonly StoredRecordRow[], seq: number): Tampered {
  const out = [...rows];
  const i = at(out, seq);
  out[i] = { ...(out[i] as StoredRecordRow), payloadRefs: '[ ]' };
  rechain(chainId, out, i);
  return { rows: out, expected: { seq: BigInt(seq), code: 'LEDGER_PAYLOAD_NOT_CANONICAL' } };
}

/**
 * The whole chain relinked and rehashed from a genesis prev_hash that is not 64 zeros: every
 * link and hash holds, so only the genesis check sees it (Step 0H-review).
 */
export function genesisNotZero(chainId: string, rows: readonly StoredRecordRow[]): Tampered {
  const out = [...rows];
  out[0] = rehash(chainId, { ...(out[0] as StoredRecordRow), prevHash: '1'.repeat(64) });
  for (let i = 1; i < out.length; i++) {
    out[i] = rehash(chainId, { ...(out[i] as StoredRecordRow), prevHash: (out[i - 1] as StoredRecordRow).recordHash });
  }
  return { rows: out, expected: { seq: 1n, code: 'LEDGER_PREV_HASH_MISMATCH' } };
}

/** The stored columns a tamper can edit one at a time (Step 0H-review, item 3). */
export type EditableField = 'prevHash' | 'recordHash' | 'type' | 'schemaVersion' | 'payloadRefs' | 'writtenAt' | 'spoolId';

/**
 * One stored column edited and nothing rehashed. prev_hash is checked before the hash, so
 * an edited prev_hash is LEDGER_PREV_HASH_MISMATCH; every other column is covered by the
 * record hash, so LEDGER_HASH_MISMATCH. Each edit keeps the column's database constraints.
 */
export function editField(chainId: string, rows: readonly StoredRecordRow[], seq: number, field: EditableField): Tampered {
  void chainId;
  const out = [...rows];
  const i = at(out, seq);
  const r = out[i] as StoredRecordRow;
  const flip = (h: string): string => (h.startsWith('0') ? `1${h.slice(1)}` : `0${h.slice(1)}`);
  const edited: StoredRecordRow = (() => {
    switch (field) {
      case 'prevHash':
        return { ...r, prevHash: flip(r.prevHash) };
      case 'recordHash':
        return { ...r, recordHash: flip(r.recordHash) };
      case 'type':
        return { ...r, type: 'ledger-synthetic-x' };
      case 'schemaVersion':
        return { ...r, schemaVersion: r.schemaVersion + 1 };
      case 'payloadRefs':
        return { ...r, payloadRefs: canonicalJsonText([{ licence: 'IBKR', sha256: createHash('sha256').update(`edited:${seq}`).digest('hex') }]) };
      case 'writtenAt':
        return { ...r, writtenAtMicros: (BigInt(r.writtenAtMicros) + 1n).toString() };
      case 'spoolId':
        return { ...r, spoolId: fixtureUuid('edited-spool-id', seq) };
    }
  })();
  out[i] = edited;
  return { rows: out, expected: { seq: BigInt(seq), code: field === 'prevHash' ? 'LEDGER_PREV_HASH_MISMATCH' : 'LEDGER_HASH_MISMATCH' } };
}

/** written_at moved by `deltaMicros` and the row rehashed: the next row's link breaks. */
export function editWrittenAtAndRehash(chainId: string, rows: readonly StoredRecordRow[], seq: number, deltaMicros = -3_600_000_000n): Tampered {
  const out = [...rows];
  const i = at(out, seq);
  // On the last row nothing links to it, so nothing can see the change: rewrittenLastWrittenAt.
  if (i === out.length - 1) throw new RangeError('the last row has no successor; use rewrittenLastWrittenAt');
  const r = out[i] as StoredRecordRow;
  out[i] = rehash(chainId, { ...r, writtenAtMicros: (BigInt(r.writtenAtMicros) + deltaMicros).toString() });
  return { rows: out, expected: { seq: BigInt(seq + 1), code: 'LEDGER_PREV_HASH_MISMATCH' } };
}

/**
 * One record appended past the tail with a correct record_hash over its own fields but a
 * prev_hash that is not the tail's hash (here the hash of the row before the tail: a fork).
 */
export function appendWrongPrev(chainId: string, rows: readonly StoredRecordRow[]): Tampered {
  const out = [...rows];
  const n = out.length;
  const forkedFrom = n >= 2 ? (out[n - 2] as StoredRecordRow).recordHash : ZERO_HASH;
  const tail = out[n - 1] as StoredRecordRow;
  out.push(
    rehash(chainId, {
      ...tail,
      seq: String(n + 1),
      prevHash: forkedFrom,
      payload: canonicalJsonText({ kind: 'SYNTHETIC', note: 'appended with the wrong prev_hash', n: n + 1 }),
      writtenAtMicros: (BigInt(tail.writtenAtMicros) + 1_000_001n).toString(),
      spoolId: fixtureUuid('append-wrong-prev', n + 1),
    }),
  );
  return { rows: out, expected: { seq: BigInt(n + 1), code: 'LEDGER_PREV_HASH_MISMATCH' } };
}

/** A tamper that a hash chain cannot see, and what only the status cross-check reports. */
export interface Truncated {
  readonly rows: readonly StoredRecordRow[];
  /** The highest last_sealed_seq a sealer recorded before the cut (the chain's length). */
  readonly sealedSeq: bigint;
  /** What verifyChainWithTail reports while a status row still holds sealedSeq. */
  readonly expected: { readonly seq: bigint; readonly code: VerifyCode; readonly detail: RegExp };
}

/** The last `count` rows deleted (count may be the whole chain). */
export function truncateTail(chainId: string, rows: readonly StoredRecordRow[], count: number): Truncated {
  void chainId;
  if (count < 1 || count > rows.length) throw new RangeError('count must be from 1 to the chain length');
  const kept = rows.slice(0, rows.length - count);
  return {
    rows: kept,
    sealedSeq: BigInt(rows.length),
    expected: { seq: BigInt(kept.length + 1), code: 'LEDGER_SEQ_GAP', detail: /^TAIL_BELOW_STATUS/ },
  };
}

/**
 * The tail cut at `from` and rewritten: new, correctly chained rows from `from` to at least
 * the old length. Neither the chain nor the status cross-check can see it (OD-19; the
 * outside anchor of Steps 6a and 13d is the control).
 */
export function tailRewritten(chainId: string, rows: readonly StoredRecordRow[], from: number): StoredRecordRow[] {
  const out = rows.slice(0, from - 1).map((r) => ({ ...r }));
  for (let s = from; s <= rows.length; s++) {
    const old = rows[s - 1] as StoredRecordRow;
    out.push({ ...old, payload: canonicalJsonText({ kind: 'SYNTHETIC', note: 'rewritten', n: s }), spoolId: fixtureUuid('tail-rewritten', s) });
  }
  return rechain(chainId, out, from - 1);
}

/** The last row's written_at moved and the row rehashed: a valid chain, invisible to every check (OD-19). */
export function rewrittenLastWrittenAt(chainId: string, rows: readonly StoredRecordRow[], deltaMicros = -3_600_000_000n): StoredRecordRow[] {
  const out = [...rows];
  const r = out[out.length - 1] as StoredRecordRow;
  out[out.length - 1] = rehash(chainId, { ...r, writtenAtMicros: (BigInt(r.writtenAtMicros) + deltaMicros).toString() });
  return out;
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
