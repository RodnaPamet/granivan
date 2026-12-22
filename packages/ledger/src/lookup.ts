// The read of one sealed record (Step 1e). The Executor asks, before it reserves an entry,
// "is the cycle record this ticket names sealed in the ledger?" (G6, G25). Step 0d exported
// no lookup of one record; these two are the only ones, on the caller's transaction:
//
// - sealedRecordIsPresent: the exact key a seal returned (SealedRecord: chain id, seq and
//   record hash). True only when that row is in ledger_record.
// - findSealedRecord: a record by its chain, type and record hash (what a ticket carries,
//   v0's proposal_hash), with the seq the seal gave it; null when there is none.
//
// Neither recomputes the hash (the verifier does, over whole chains); a failed read throws,
// and the caller sends nothing.
import type { Tx } from '@granivan/db';
import type { ChainId } from './chain-id.ts';
import { LedgerError } from './codes.ts';
import { toLedgerDbError } from './db-error.ts';

const SHA256_RE = /^[0-9a-f]{64}$/;

export interface SealedRecordKey {
  readonly chainId: ChainId;
  readonly seq: bigint;
  readonly recordHash: string;
}

export interface FoundSealedRecord extends SealedRecordKey {
  readonly type: string;
  readonly schemaVersion: number;
}

function checkHash(recordHash: string): void {
  if (!SHA256_RE.test(recordHash)) throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'a record hash is 64 lowercase hex characters');
}

export async function sealedRecordIsPresent(tx: Tx, key: SealedRecordKey): Promise<boolean> {
  checkHash(key.recordHash);
  if (key.seq < 1n) throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'a seq is 1 or more');
  try {
    const rows = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM public.ledger_record
       WHERE chain_id = ${key.chainId} AND seq = ${key.seq}::bigint AND record_hash = ${key.recordHash}`;
    return (rows[0]?.n ?? 0) === 1;
  } catch (err) {
    throw toLedgerDbError(err);
  }
}

export async function findSealedRecord(tx: Tx, chainId: ChainId, type: string, recordHash: string): Promise<FoundSealedRecord | null> {
  checkHash(recordHash);
  try {
    const rows = await tx.$queryRaw<{ seq: string; type: string; schema_version: number }[]>`SELECT seq::text AS seq, type, schema_version
        FROM public.ledger_record WHERE chain_id = ${chainId} AND type = ${type} AND record_hash = ${recordHash}
       ORDER BY seq LIMIT 2`;
    const r = rows[0];
    if (r === undefined) return null;
    // A record hash covers its seq and its chain link, so two rows with one hash cannot both verify.
    if (rows.length !== 1) throw new LedgerError('LEDGER_HASH_MISMATCH', 'two records carry one record hash');
    return { chainId, seq: BigInt(r.seq), recordHash, type: r.type, schemaVersion: r.schema_version };
  } catch (err) {
    if (err instanceof LedgerError) throw err;
    throw toLedgerDbError(err);
  }
}
