// The worker's one hold (Step 1g0 item 4 and item 6; OD-88, §5.5): CALENDAR_NOT_COVERED on the
// account, which sets REDUCING (packages/core tradingStateOf) until the owner signs the lift
// (Step 1g). The worker holds SELECT and INSERT on four columns of trading_trigger, never
// UPDATE: it cannot clear a hold. It places one only when no CALENDAR_NOT_COVERED row is held
// for the account (the owner's ruling of 2026-12-22), so a failing daily check and every
// refused cycle after it leave one held row, not one each. The row is written in the caller's
// transaction, so it commits with the claim and the refusal that caused it; the database
// stamps held_at and held_by. Returns whether a row was written.
import { TradingTriggerRepository, type AccountId, type Tx } from '@granivan/db';

export const CALENDAR_TRIGGER_CODE = 'CALENDAR_NOT_COVERED';

export async function holdCalendarNotCovered(tx: Tx, accountId: AccountId): Promise<boolean> {
  return TradingTriggerRepository.hold(tx, accountId, { code: CALENDAR_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: true });
}

/**
 * Step 1g (§5.5): stale or unavailable decision data holds the account REDUCING with
 * DATA_STALE, through the same INSERT grant. A cycle refused SNAPSHOT_INPUT_MISSING at the
 * records or market-data stage is that case: a source that should have answered did not (G18).
 */
export const DATA_STALE_TRIGGER_CODE = 'DATA_STALE';
export const DATA_STALE_STAGES = ['RECORDS', 'MARKET_DATA'] as const;

export function isStaleData(code: string, stage: string): boolean {
  return code === 'SNAPSHOT_INPUT_MISSING' && (DATA_STALE_STAGES as readonly string[]).includes(stage);
}

export async function holdDataStale(tx: Tx, accountId: AccountId): Promise<void> {
  await TradingTriggerRepository.hold(tx, accountId, { code: DATA_STALE_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: false });
}
