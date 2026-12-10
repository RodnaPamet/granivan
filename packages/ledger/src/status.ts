// The writable signal (Step 0d item 5, OD-86). A process reads its own ledger_status row
// for a chain through public.ledger_writable, the one verdict rule TypeScript and Python
// share, judged against the database clock. Anything that is not one known row is
// UNKNOWN/READ_FAILED, and UNKNOWN is not writable.
//
// The prompt names readLedgerWritable(chainId); its required options (client, process
// name, two limits) are constructor options, so it is a method of the reader the factory
// returns (spec 1.1, "adapt").
import type { DbClient } from '@granivan/db';
import type { ChainId } from './chain-id.ts';
import { functionOption, intOption, optionsObject, processNameOption, requireKey } from './config.ts';

export type LedgerWritable = 'WRITABLE' | 'UNWRITABLE' | 'UNKNOWN';
export type LedgerWritableReason =
  | 'OK'
  | 'LATEST_ATTEMPT_FAILED'
  | 'SEALER_STALE'
  | 'UNSEALED_TOO_OLD'
  | 'NO_ROW'
  | 'NOT_OWNER'
  | 'LIMIT_INVALID'
  | 'READ_FAILED';

export interface LedgerWritableReading {
  readonly verdict: LedgerWritable;
  readonly reason: LedgerWritableReason;
}

export interface LedgerWritableReaderOptions {
  readonly db: DbClient;
  readonly processName: string;
  /** Required, no default; 0e's loader checks it is above 2 x the sealer's passIntervalMs. */
  readonly sealerSeenLimitMs: number;
  readonly oldestUnsealedLimitMs: number;
}

const VERDICT_OF: Readonly<Record<string, LedgerWritable>> = {
  OK: 'WRITABLE',
  LATEST_ATTEMPT_FAILED: 'UNWRITABLE',
  SEALER_STALE: 'UNWRITABLE',
  UNSEALED_TOO_OLD: 'UNWRITABLE',
  NO_ROW: 'UNKNOWN',
  NOT_OWNER: 'UNKNOWN',
  LIMIT_INVALID: 'UNKNOWN',
};

const READ_FAILED: LedgerWritableReading = { verdict: 'UNKNOWN', reason: 'READ_FAILED' };

/** True only for WRITABLE: every consumer treats UNKNOWN as UNWRITABLE. */
export function isLedgerWritable(v: LedgerWritable): boolean {
  return v === 'WRITABLE';
}

export function createLedgerWritableReader(options: LedgerWritableReaderOptions): {
  read(chainId: ChainId): Promise<LedgerWritableReading>;
  readLedgerWritable(chainId: ChainId): Promise<LedgerWritable>;
} {
  const o = optionsObject(options, 'options');
  const db = requireKey(o, 'db') as DbClient;
  functionOption(db as unknown as Record<string, unknown>, 'transaction');
  const processName = processNameOption(o);
  const seen = intOption(o, 'sealerSeenLimitMs', 1, 2_147_483_647);
  const unsealed = intOption(o, 'oldestUnsealedLimitMs', 1, 2_147_483_647);

  async function read(chainId: ChainId): Promise<LedgerWritableReading> {
    try {
      const rows = await db.transaction((tx) =>
        tx.$queryRaw<{ verdict: unknown; reason: unknown }[]>`SELECT w.verdict, w.reason
          FROM public.ledger_writable(${chainId}::text, ${processName}::text, ${seen}::integer, ${unsealed}::integer) AS w`,
      );
      const row = rows[0];
      if (rows.length !== 1 || row === undefined || typeof row.reason !== 'string') return READ_FAILED;
      const verdict = VERDICT_OF[row.reason];
      if (verdict === undefined || row.verdict !== verdict) return READ_FAILED;
      return { verdict, reason: row.reason as LedgerWritableReason };
    } catch {
      return READ_FAILED;
    }
  }

  return { read, readLedgerWritable: async (chainId) => (await read(chainId)).verdict };
}
