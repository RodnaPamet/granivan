// The record hash (Step 0d item 2, spec 2.2), computed in TypeScript independently of the
// SQL function public.ledger_record_hash. The bytes:
//   UTF8("granivan.ledger-record/1") ‖ LP(chain_id) ‖ LP(seq) ‖ LP(prev_hash) ‖ LP(type)
//   ‖ LP(schema_version) ‖ LP(payload) ‖ LP(payload_refs) ‖ LP(written_at) ‖ LP(spool_id)
// with LP(x) = uint32 big-endian byte length of UTF8(x), then UTF8(x). The tag is not
// length-prefixed; core's contentId refuses the domain, so the two hash families cannot
// collide. No key and no secret: anyone holding the rows can recompute it (spec 2.2.1).
import { createHash } from 'node:crypto';
import { Instant } from '@granivan/core';
import { LedgerError } from './codes.ts';
import { isChainId, UUID_V4_RE } from './chain-id.ts';

export const LEDGER_RECORD_DOMAIN = 'granivan.ledger-record/1';
export const ZERO_HASH = '0'.repeat(64);
export const MAX_SEQ = 9_223_372_036_854_775_807n;
const HASH_RE = /^[0-9a-f]{64}$/;

export interface RecordHashFields {
  readonly chainId: string;
  readonly seq: bigint;
  readonly prevHash: string;
  readonly type: string;
  readonly schemaVersion: number;
  readonly payload: string;
  readonly payloadRefs: string;
  /** 0b2's Instant canonical form, YYYY-MM-DDTHH:MM:SS.ffffffZ. */
  readonly writtenAt: string;
  readonly spoolId: string;
}

function invalid(why: string): never {
  throw new LedgerError('LEDGER_ARGUMENT_INVALID', why);
}

function checkFields(f: RecordHashFields): void {
  for (const [k, v] of Object.entries(f)) {
    if (typeof v === 'string' && !v.isWellFormed()) invalid(`${k} is not well-formed UTF-16`);
  }
  if (!isChainId(f.chainId)) invalid('chainId is not "system" or a lowercase UUID v4');
  if (typeof f.seq !== 'bigint' || f.seq < 1n || f.seq > MAX_SEQ) invalid('seq must be a bigint from 1 to 2^63-1');
  if (!HASH_RE.test(f.prevHash)) invalid('prevHash must be 64 lowercase hex');
  if (typeof f.type !== 'string' || f.type.length === 0) invalid('type must be a non-empty string');
  if (!Number.isSafeInteger(f.schemaVersion) || f.schemaVersion < 1) invalid('schemaVersion must be a safe integer >= 1');
  if (typeof f.payload !== 'string' || typeof f.payloadRefs !== 'string') invalid('payload and payloadRefs are text');
  try {
    if (Instant.parse(f.writtenAt).toString() !== f.writtenAt) invalid('writtenAt is not canonical');
  } catch (err) {
    if (err instanceof LedgerError) throw err;
    invalid('writtenAt is not an Instant in canonical form');
  }
  if (!UUID_V4_RE.test(f.spoolId)) invalid('spoolId must be a lowercase UUID v4');
}

function lengthPrefixed(text: string): Buffer {
  const bytes = Buffer.from(text, 'utf8');
  const out = Buffer.alloc(4 + bytes.length);
  out.writeUInt32BE(bytes.length, 0);
  bytes.copy(out, 4);
  return out;
}

/** The exact bytes that are hashed, for vectors and debugging. */
export function recordHashPreimage(f: RecordHashFields): Uint8Array {
  checkFields(f);
  return Buffer.concat([
    Buffer.from(LEDGER_RECORD_DOMAIN, 'utf8'),
    lengthPrefixed(f.chainId),
    lengthPrefixed(f.seq.toString(10)),
    lengthPrefixed(f.prevHash),
    lengthPrefixed(f.type),
    lengthPrefixed(String(f.schemaVersion)),
    lengthPrefixed(f.payload),
    lengthPrefixed(f.payloadRefs),
    lengthPrefixed(f.writtenAt),
    lengthPrefixed(f.spoolId),
  ]);
}

/** Lowercase hex SHA-256 of the preimage. */
export function recordHash(f: RecordHashFields): string {
  return createHash('sha256').update(recordHashPreimage(f)).digest('hex');
}
