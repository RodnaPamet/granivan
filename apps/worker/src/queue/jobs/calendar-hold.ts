// The worker's one hold (Step 1g0 item 4 and item 6; OD-88, §5.5): CALENDAR_NOT_COVERED on the
// account, which sets REDUCING (packages/core tradingStateOf) until the owner signs the lift
// (Step 1g). The worker holds INSERT on four columns of trading_trigger and nothing else there
// (no SELECT, never UPDATE): it cannot see a hold already in place, so it never skips one, and
// it cannot clear one. The row is written in the caller's transaction, so it commits with the
// claim and the refusal that caused it; the database stamps held_at and held_by.
import { TradingTriggerRepository, type AccountId, type Tx } from '@granivan/db';

export const CALENDAR_TRIGGER_CODE = 'CALENDAR_NOT_COVERED';

export async function holdCalendarNotCovered(tx: Tx, accountId: AccountId): Promise<void> {
  await TradingTriggerRepository.hold(tx, accountId, { code: CALENDAR_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: false });
}
