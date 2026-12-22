// The trading_trigger read (Step 1d item 6a; architecture §5.3, §5.5). One query: the
// account's held triggers (cleared_at null). The state rule over its result is one pure
// function in packages/core (tradingStateOf), which reads a failed read as HALTED. A read
// with more held rows than the bound is reported as truncated, and the caller reads it as
// failed: a HALT past the bound is never missed.
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';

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
  /**
   * Holds a trigger (Step 1e: the Executor's UNKNOWN, hard-cap and ledger triggers), on the
   * caller's transaction so it commits with the journal change that caused it. With
   * `once`, a trigger already held with the same code, scope and structure is not held
   * again; returns whether a row was written.
   */
  async hold(tx: Tx, accountId: AccountId, t: { readonly code: string; readonly scope: 'ACCOUNT' | 'STRUCTURE'; readonly structureId: string | null; readonly once: boolean }): Promise<boolean> {
    if (t.once) {
      const held = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM public.trading_trigger
         WHERE account_id = ${accountId} AND code = ${t.code} AND scope = ${t.scope}
           AND structure_id IS NOT DISTINCT FROM ${t.structureId} AND cleared_at IS NULL`;
      if ((held[0]?.n ?? 0) > 0) return false;
    }
    const n = await tx.$executeRaw`INSERT INTO public.trading_trigger (account_id, code, scope, structure_id)
      VALUES (${accountId}, ${t.code}, ${t.scope}, ${t.structureId})`;
    if (n !== 1) throw new DbError('JOURNAL_NOT_WRITTEN', `the trigger insert wrote ${n} rows`);
    return true;
  },


  /**
   * Clears every held row of `code` (Step 1g: the owner's signed lift, applied by the
   * Executor's owner-control step only; tests/guards/the-reconciler-never-clears-a-trigger-
   * cancels-an-order-or-adopts.test.ts names the one caller). A lift clears every held row of
   * the code, account and structure rows alike, so a hold placed again and again (the
   * worker's, which cannot read what it holds) lifts as one. Returns the rows cleared; the
   * database stamps cleared_at and cleared_by.
   */
  async clearCode(tx: Tx, accountId: AccountId, code: string): Promise<number> {
    return tx.$executeRaw`UPDATE public.trading_trigger SET cleared_at = now()
      WHERE account_id = ${accountId} AND code = ${code} AND cleared_at IS NULL`;
  },

  /** Clears every held structure row of one structure, of any code (the owner's signed unfreeze). */
  async clearStructure(tx: Tx, accountId: AccountId, structureId: string): Promise<number> {
    return tx.$executeRaw`UPDATE public.trading_trigger SET cleared_at = now()
      WHERE account_id = ${accountId} AND scope = 'STRUCTURE' AND structure_id = ${structureId} AND cleared_at IS NULL`;
  },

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
