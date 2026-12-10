// The only database calls a sealer makes (Step 0d, spec 2.4.6), injectable so the
// sealer's unit tests run without a database and the crash tests can stop a child inside
// an append. Every call is its own short transaction; appendAndRecord appends and writes
// the status SUCCESS in one, so last_sealed_seq can never run ahead of the chain.
import type { DbClient } from '@granivan/db';
import { appendPrepared } from '../append.ts';
import type { ChainId } from '../chain-id.ts';
import { toLedgerDbError } from '../db-error.ts';
import type { SpoolLineRecord } from '../spool/line.ts';

export interface AppendResult {
  readonly seq: bigint;
  readonly recordHash: string;
  readonly replayed: boolean;
}

export interface OwnedRow {
  readonly chainId: ChainId;
  readonly oldestUnsealedAt: string | null;
}

export interface DatabaseIdentity {
  readonly database: string;
  /** lower(database_binding.binding): 0c stores PAPER/LIVE. */
  readonly binding: string | null;
}

export interface SealerDbPort {
  /** ledger_instant_text(clock_timestamp()). */
  dbTime(): Promise<string>;
  identity(): Promise<DatabaseIdentity>;
  ownedRows(processName: string): Promise<readonly OwnedRow[]>;
  appendAndRecord(line: SpoolLineRecord, oldestUnsealedAt: string | null, spoolFailure: boolean): Promise<AppendResult>;
  recordStatus(chainId: ChainId, event: 'SEEN' | 'FAILURE', failureCode: string | null, oldestUnsealedAt: string | null): Promise<void>;
  countSealed(spoolIds: readonly string[]): Promise<number>;
}

export interface PortHooks {
  /** Runs inside appendAndRecord's transaction after the append, before the commit (crash tests). */
  readonly afterAppend?: (line: SpoolLineRecord) => Promise<void>;
}

async function run<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw toLedgerDbError(err);
  }
}

export function postgresSealerDbPort(db: DbClient, processName: string, lockTimeoutMs: number, hooks: PortHooks = {}): SealerDbPort {
  return {
    dbTime: () =>
      run(async () => {
        const rows = await db.transaction((tx) => tx.$queryRaw<{ t: string }[]>`SELECT public.ledger_instant_text(pg_catalog.clock_timestamp()) AS t`);
        return (rows[0] as { t: string }).t;
      }),
    identity: () =>
      run(async () => {
        const rows = await db.transaction((tx) =>
          tx.$queryRaw<{ db: string; binding: string | null }[]>`SELECT pg_catalog.current_database()::text AS db,
             (SELECT lower(b.binding) FROM public.database_binding b) AS binding`,
        );
        const r = rows[0] as { db: string; binding: string | null };
        return { database: r.db, binding: r.binding };
      }),
    ownedRows: (name) =>
      run(async () => {
        const rows = await db.transaction((tx) =>
          tx.$queryRaw<{ chain_id: string; oldest: string | null }[]>`SELECT s.chain_id, public.ledger_instant_text(s.oldest_unsealed_at) AS oldest
             FROM public.ledger_status s WHERE s.process_name = ${name}::text AND s.owner_role = session_user::text
             ORDER BY s.chain_id LIMIT 10000`,
        );
        return rows.map((r) => ({ chainId: r.chain_id as ChainId, oldestUnsealedAt: r.oldest }));
      }),
    appendAndRecord: (line, oldest, spoolFailure) =>
      run(() =>
        db.transaction(async (tx) => {
          const sealed = await appendPrepared(tx, line, line.spoolId, lockTimeoutMs);
          await hooks.afterAppend?.(line);
          await tx.$queryRaw`SELECT public.ledger_status_write(${line.chainId}::text, ${processName}::text, 'SUCCESS'::text,
            ${sealed.seq.toString()}::bigint, NULL::text, ${oldest}::timestamptz)`;
          if (spoolFailure) {
            await tx.$queryRaw`SELECT public.ledger_status_write(${line.chainId}::text, ${processName}::text, 'FAILURE'::text,
              NULL::bigint, 'LEDGER_SPOOL_UNWRITABLE'::text, ${oldest}::timestamptz)`;
          }
          return { seq: sealed.seq, recordHash: sealed.recordHash, replayed: sealed.replayed };
        }),
      ),
    recordStatus: (chainId, event, failureCode, oldest) =>
      run(async () => {
        await db.transaction((tx) =>
          tx.$queryRaw`SELECT public.ledger_status_write(${chainId}::text, ${processName}::text, ${event}::text,
            NULL::bigint, ${failureCode}::text, ${oldest}::timestamptz)`,
        );
      }),
    countSealed: (spoolIds) =>
      run(async () => {
        if (spoolIds.length === 0) return 0;
        const rows = await db.transaction((tx) =>
          tx.$queryRaw<{ n: string }[]>`SELECT count(*)::text AS n FROM public.ledger_record r WHERE r.spool_id = ANY(${[...spoolIds]}::text[])`,
        );
        return Number((rows[0] as { n: string }).n);
      }),
  };
}
