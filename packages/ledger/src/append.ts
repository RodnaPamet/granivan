// sealInTransaction (Step 0d item 8, spec 2.8.2): one record, appended through
// public.ledger_append in the caller's transaction, so it commits or rolls back with the
// caller's own write. It writes no spool line. The chain lock is held until the caller's
// transaction ends: a long transaction blocks that chain for its length.
//
// Every parameter is cast explicitly: a JS number may bind as int8, and function
// resolution has no implicit int8 -> integer.
import { randomUUID } from 'node:crypto';
import { Instant } from '@granivan/core';
import type { Tx } from '@granivan/db';
import { LedgerError } from './codes.ts';
import type { ChainId } from './chain-id.ts';
import { lockTimeoutOption, optionsObject } from './config.ts';
import { toLedgerDbError } from './db-error.ts';
import { prepareRecord, type LedgerRecordInput, type PreparedRecord } from './record.ts';
import type { RecordTypeRegistry } from './record-types.ts';

export interface SealedRecord {
  readonly chainId: ChainId;
  readonly seq: bigint;
  readonly recordHash: string;
  readonly writtenAt: Instant;
  readonly spoolId: string;
  readonly replayed: boolean;
}

export interface AppendOptions {
  /** The wait for the chain lock, 1..60000 ms; required (item 3). */
  readonly lockTimeoutMs: number;
}

interface AppendRow {
  seq: string;
  record_hash: string;
  written_at: string;
  replayed: boolean;
}

/** Calls ledger_append on `tx` with a prepared record. Used by sealInTransaction and the sealer. */
export async function appendPrepared(tx: Tx, record: PreparedRecord, spoolId: string, lockTimeoutMs: number): Promise<SealedRecord> {
  let rows: AppendRow[];
  try {
    rows = await tx.$queryRaw<AppendRow[]>`SELECT a.seq::text AS seq, a.record_hash, a.written_at, a.replayed
      FROM public.ledger_append(${record.chainId}::text, ${record.type}::text, ${record.schemaVersion}::integer,
        ${record.payloadText}::text, ${record.payloadRefsText}::text, ${spoolId}::text, ${lockTimeoutMs}::integer) AS a`;
  } catch (err) {
    throw toLedgerDbError(err);
  }
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) throw new LedgerError('LEDGER_ARGUMENT_INVALID', `ledger_append returned ${rows.length} rows`);
  return {
    chainId: record.chainId,
    seq: BigInt(row.seq),
    recordHash: row.record_hash,
    // Strict canonical form: a cross-check that SQL's text form equals 0b2's.
    writtenAt: Instant.parse(row.written_at),
    spoolId,
    replayed: row.replayed,
  };
}

export async function sealInTransaction(
  tx: Tx,
  record: LedgerRecordInput,
  registry: RecordTypeRegistry,
  options: AppendOptions,
): Promise<SealedRecord> {
  const lockTimeoutMs = lockTimeoutOption(optionsObject(options, 'options'));
  const prepared = prepareRecord(record, registry);
  return appendPrepared(tx, prepared, randomUUID(), lockTimeoutMs);
}
