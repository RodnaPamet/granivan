// The one verifier (Step 0d item 7, spec 2.7). It walks one chain in keyset pages on its
// primary key (chain_id, seq), each page its own short read, holding at most one page of
// rows. It reads maxSeq first and verifies up to it, so appends made after the start are
// ignored. It never reads vendor_blob: a chain verifies with every blob purged (G43).
//
// Per row, in this fixed order (Step 0d2 reports the same first seq and code):
//   1. seq is the next expected (1, 2, ...)          -> LEDGER_SEQ_GAP
//   2. prev_hash is the previous record_hash (genesis: 64 zeros) -> LEDGER_PREV_HASH_MISMATCH
//   3. recordHash(fields) equals record_hash          -> LEDGER_HASH_MISMATCH
//   4. payload and payload_refs are canonical, refs well-formed -> LEDGER_PAYLOAD_NOT_CANONICAL
// A deleted tail, or a whole tail rewritten with valid payloads, is invisible to a hash
// chain; the outside anchor (6a, 13d) and the CLI's status cross-check address it.
import { Instant, canonicalJsonText, parseJson } from '@granivan/core';
import type { DbClient } from '@granivan/db';
import { recordHash, ZERO_HASH } from '../hash.ts';
import { prepareRefs } from '../record.ts';

export const PAGE_SIZE = 10_000;

export interface StoredRecordRow {
  readonly seq: string;
  readonly prevHash: string;
  readonly recordHash: string;
  readonly type: string;
  readonly schemaVersion: number;
  readonly payload: string;
  readonly payloadRefs: string;
  /** Epoch microseconds as decimal text, read in SQL; never a driver Date. */
  readonly writtenAtMicros: string;
  readonly spoolId: string;
}

export interface ChainPageSource {
  readPage(chainId: string, afterSeq: bigint, limit: number): Promise<readonly StoredRecordRow[]>;
  maxSeq(chainId: string): Promise<bigint | null>;
  nextChains(after: string | null, limit: number): Promise<readonly string[]>;
}

export type VerifyCode = 'LEDGER_SEQ_GAP' | 'LEDGER_PREV_HASH_MISMATCH' | 'LEDGER_HASH_MISMATCH' | 'LEDGER_PAYLOAD_NOT_CANONICAL';
export type VerifyResult =
  | { readonly ok: true; readonly chainId: string; readonly records: bigint; readonly lastHash: string | null }
  | { readonly ok: false; readonly chainId: string; readonly seq: bigint; readonly code: VerifyCode; readonly detail: string };

function isCanonical(text: string): boolean {
  try {
    return canonicalJsonText(parseJson(text)) === text;
  } catch {
    return false;
  }
}

function refsCanonical(text: string): boolean {
  if (!isCanonical(text)) return false;
  try {
    return prepareRefs(parseJson(text)) === text;
  } catch {
    return false;
  }
}

export async function verifyChain(source: ChainPageSource, chainId: string, pageSize: number = PAGE_SIZE): Promise<VerifyResult> {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError('pageSize must be a positive integer');
  const max = await source.maxSeq(chainId);
  if (max === null) return { ok: true, chainId, records: 0n, lastHash: null };
  let expected = 1n;
  let prev = ZERO_HASH;
  let after = 0n;
  const fail = (seq: bigint, code: VerifyCode, detail: string): VerifyResult => ({ ok: false, chainId, seq, code, detail });
  while (expected <= max) {
    const page = await source.readPage(chainId, after, pageSize);
    if (page.length === 0) return fail(expected, 'LEDGER_SEQ_GAP', `expected ${expected}, found the end of the chain below max ${max}`);
    for (const row of page) {
      const seq = BigInt(row.seq);
      if (seq > max) return { ok: true, chainId, records: max, lastHash: prev };
      if (seq !== expected) return fail(seq, 'LEDGER_SEQ_GAP', `expected ${expected}, found ${seq}`);
      if (row.prevHash !== prev) return fail(seq, 'LEDGER_PREV_HASH_MISMATCH', `prev_hash ${row.prevHash} is not ${prev}`);
      let computed: string;
      try {
        computed = recordHash({
          chainId,
          seq,
          prevHash: row.prevHash,
          type: row.type,
          schemaVersion: row.schemaVersion,
          payload: row.payload,
          payloadRefs: row.payloadRefs,
          writtenAt: Instant.fromEpochMicros(BigInt(row.writtenAtMicros)).toString(),
          spoolId: row.spoolId,
        });
      } catch (err) {
        return fail(seq, 'LEDGER_HASH_MISMATCH', `the stored fields cannot be hashed: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (computed !== row.recordHash) return fail(seq, 'LEDGER_HASH_MISMATCH', `record_hash ${row.recordHash}, recomputed ${computed}`);
      if (!isCanonical(row.payload)) return fail(seq, 'LEDGER_PAYLOAD_NOT_CANONICAL', 'payload is not canonical JSON');
      if (!refsCanonical(row.payloadRefs)) return fail(seq, 'LEDGER_PAYLOAD_NOT_CANONICAL', 'payload_refs is not a canonical, sorted array of {licence, sha256}');
      prev = row.recordHash;
      after = seq;
      expected = seq + 1n;
    }
  }
  return { ok: true, chainId, records: max, lastHash: prev };
}

/**
 * Reads through 0c's client, each call its own short transaction. Every column is
 * qualified and no output column is named like one the query sorts or filters on: a
 * bare ORDER BY seq after seq::text would sort as text (1, 10, 11, ..., 2).
 */
export function postgresChainSource(db: DbClient): ChainPageSource {
  return {
    async readPage(chainId, afterSeq, limit) {
      const rows = await db.transaction((tx) =>
        tx.$queryRaw<
          {
            seq_text: string;
            prev_hash: string;
            record_hash: string;
            type: string;
            schema_version: number;
            payload: string;
            payload_refs: string;
            written_at_us: string;
            spool_id: string;
          }[]
        >`SELECT r.seq::text AS seq_text, r.prev_hash, r.record_hash, r.type, r.schema_version, r.payload, r.payload_refs,
                 ((EXTRACT(EPOCH FROM r.written_at) * 1000000)::numeric(30,0))::text AS written_at_us, r.spool_id
            FROM public.ledger_record r
           WHERE r.chain_id = ${chainId}::text AND r.seq > ${afterSeq.toString()}::bigint
           ORDER BY r.seq LIMIT ${limit}::integer`,
      );
      return rows.map((r) => ({
        seq: r.seq_text,
        prevHash: r.prev_hash,
        recordHash: r.record_hash,
        type: r.type,
        schemaVersion: r.schema_version,
        payload: r.payload,
        payloadRefs: r.payload_refs,
        writtenAtMicros: r.written_at_us,
        spoolId: r.spool_id,
      }));
    },
    async maxSeq(chainId) {
      const rows = await db.transaction((tx) =>
        tx.$queryRaw<{ max_seq: string | null }[]>`SELECT max(r.seq)::text AS max_seq FROM public.ledger_record r WHERE r.chain_id = ${chainId}::text`,
      );
      const v = rows[0]?.max_seq ?? null;
      return v === null ? null : BigInt(v);
    },
    // --all walks every chain that has a record or a status row with a sealed seq (Step
    // 0H-review): a chain whose every record was deleted, or a TRUNCATE, leaves no record to
    // list, and only its status row says it existed, so the tail cross-check can report it.
    async nextChains(after, limit) {
      const rows = await db.transaction((tx) =>
        tx.$queryRaw<{ chain: string }[]>`SELECT c.chain FROM (SELECT r.chain_id AS chain FROM public.ledger_record r
           UNION SELECT s.chain_id AS chain FROM public.ledger_status s WHERE s.last_sealed_seq IS NOT NULL) c
           WHERE c.chain > ${after ?? ''}::text ORDER BY c.chain LIMIT ${limit}::integer`,
      );
      return rows.map((r) => r.chain);
    },
  };
}

/** The highest last_sealed_seq any sealer recorded for the chain (the CLI's tail cross-check). */
export interface StatusTailSource {
  maxSealedSeq(chainId: string): Promise<bigint | null>;
}

export function postgresStatusTailSource(db: DbClient): StatusTailSource {
  return {
    async maxSealedSeq(chainId) {
      const rows = await db.transaction((tx) =>
        tx.$queryRaw<{ m: string | null }[]>`SELECT max(s.last_sealed_seq)::text AS m FROM public.ledger_status s WHERE s.chain_id = ${chainId}::text`,
      );
      const v = rows[0]?.m ?? null;
      return v === null ? null : BigInt(v);
    },
  };
}

/**
 * verifyChain, then the tail cross-check: a sealer writes last_sealed_seq in its append's
 * transaction, so a value read before maxSeq can never exceed it unless the tail was cut.
 * Reported beside verifyChain's result, never instead of a break it found.
 */
export async function verifyChainWithTail(
  source: ChainPageSource,
  status: StatusTailSource,
  chainId: string,
  pageSize: number = PAGE_SIZE,
): Promise<VerifyResult> {
  const sealed = await status.maxSealedSeq(chainId);
  const r = await verifyChain(source, chainId, pageSize);
  if (r.ok && sealed !== null && sealed > r.records) {
    return {
      ok: false,
      chainId,
      seq: r.records + 1n,
      code: 'LEDGER_SEQ_GAP',
      detail: `TAIL_BELOW_STATUS: a sealer recorded seq ${sealed}, the chain ends at ${r.records}`,
    };
  }
  return r;
}
