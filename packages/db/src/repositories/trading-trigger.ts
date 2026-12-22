// The trading_trigger read (Step 1d item 6a; architecture §5.3, §5.5). One query: the
// account's held triggers (cleared_at null). The state rule over its result is one pure
// function in packages/core (tradingStateOf), which reads a failed read as HALTED. A read
// with more held rows than the bound is reported as truncated, and the caller reads it as
// failed: a HALT past the bound is never missed.
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';

/** The most held triggers one read returns; more is read as a failed read. */
export const HELD_TRIGGER_LIMIT = 500;

export interface HeldTriggerRow {
  readonly triggerId: string;
  readonly code: string;
  readonly scope: 'ACCOUNT' | 'STRUCTURE';
  readonly structureId: string | null;
  /** The database clock when it was held. */
  readonly heldAt: Date;
}

export interface HeldTriggers {
  readonly rows: readonly HeldTriggerRow[];
  readonly truncated: boolean;
}

export const TradingTriggerRepository = {
  async held(tx: Tx, accountId: AccountId): Promise<HeldTriggers> {
    const rows = await tx.tradingTrigger.findMany({
      where: { accountId, clearedAt: null },
      select: { triggerId: true, code: true, scope: true, structureId: true, heldAt: true },
      orderBy: [{ heldAt: 'asc' }, { triggerId: 'asc' }],
      take: HELD_TRIGGER_LIMIT + 1,
    });
    return {
      rows: rows.slice(0, HELD_TRIGGER_LIMIT).map((r) => ({
        triggerId: r.triggerId,
        code: r.code,
        scope: r.scope === 'STRUCTURE' ? 'STRUCTURE' : 'ACCOUNT',
        structureId: r.structureId,
        heldAt: r.heldAt,
      })),
      truncated: rows.length > HELD_TRIGGER_LIMIT,
    };
  },
};
