// Step 1g item 6 (architecture §5.4): entering REDUCING or HALTED cancels every working entry
// order of the account; resting exits (the profit-take) stay at the broker. §5.4 allows a cancel
// in every state but SEND_BLOCKED.
//
// Journal before the call (G6): the row moves to CANCEL_ATTEMPTED in its own transaction, then
// cancel_order is called once. The answer moves nothing here: the follow pass (recovery.ts)
// settles CANCEL_ATTEMPTED on the broker's record (G8). A row already CANCEL_ATTEMPTED is never
// cancelled again, so a cancel is never resent (G7).
import { allows, canonicalJsonText, type TradingState } from '@granivan/core';
import { ExecutorRepository, type AccountId, type JournalState } from '@granivan/db';
import type { ExecutorDeps, SenderState } from './deps.ts';
import { settle } from './journal.ts';
import type { PassSession } from './session.ts';

/** The journal states of a working order from which a cancel may be attempted. */
export const CANCELLABLE_STATES: readonly JournalState[] = ['ACKNOWLEDGED', 'PARTIALLY_FILLED', 'MODIFIED'];

export interface CancelOutcome {
  readonly clientOrderId: string;
  /** The broker answered the cancel (its record settles the state on the follow pass). */
  readonly answered: boolean;
}

export async function cancelWorkingEntries(deps: ExecutorDeps, state: SenderState, session: PassSession, accountId: AccountId, tradingState: TradingState): Promise<CancelOutcome[]> {
  if (tradingState === 'ACTIVE') return [];
  if (!allows('CANCEL_WORKING_ENTRY', { state: tradingState, frozen: false, sendBlocked: state.sendBlocked })) return [];
  const working = await deps.db.transaction((tx) => ExecutorRepository.journalInStates(tx, accountId, CANCELLABLE_STATES));
  const entries = working.rows.filter((r) => r.intent === 'ENTRY');
  const out: CancelOutcome[] = [];
  for (const r of entries) {
    const at = deps.clock.now();
    await deps.db.transaction((tx) => settle(tx, accountId, r.clientOrderId, r.state, 'CANCEL_ATTEMPTED', { rule: 'trading_state', state: tradingState, at: at.toString() }));
    const s = await session.get();
    const answer = await s.call('cancel_order', { client_order_id: r.clientOrderId });
    deps.log.warn('executor.entry_cancel', { client_order_id: r.clientOrderId, state: tradingState, answered: answer.ok, evidence: answer.ok ? 'broker' : canonicalJsonText({ code: answer.code }) });
    out.push({ clientOrderId: r.clientOrderId, answered: answer.ok });
  }
  return out;
}
