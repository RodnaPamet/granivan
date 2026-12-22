// The journal's one transition table (Step 1e item 12; architecture §4.8; G6, G7, G8).
//
// A state moves only along a pair this table names, and only on broker evidence (G8) or, for
// RESERVED → NEVER_SENT, on the restart rule (item 13: a reservation with no SEND_ATTEMPTED
// was never sent). The database holds the same table in its trigger
// (prisma/migrations/20261222140000_executor_journal, JOURNAL_TRANSITION_INVALID), and a
// database test walks every pair against it. `settle` is the one way a state moves: a
// conditional UPDATE that must touch exactly one row; zero rows raises
// JOURNAL_STATE_CONFLICT and the caller stops (never only logged).
import { GranivanError, canonicalJsonText } from '@granivan/core';
import { ExecutorRepository, type AccountId, type JournalState, type Tx } from '@granivan/db';

export const JOURNAL_TRANSITIONS: Readonly<Record<JournalState, readonly JournalState[]>> = {
  RESERVED: ['SEND_ATTEMPTED', 'NEVER_SENT'],
  SEND_ATTEMPTED: ['ACKNOWLEDGED', 'PARTIALLY_FILLED', 'FILLED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'UNKNOWN'],
  ACKNOWLEDGED: ['PARTIALLY_FILLED', 'FILLED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'MODIFY_ATTEMPTED', 'CANCEL_ATTEMPTED'],
  PARTIALLY_FILLED: ['FILLED', 'CANCELLED', 'EXPIRED', 'MODIFY_ATTEMPTED', 'CANCEL_ATTEMPTED'],
  MODIFY_ATTEMPTED: ['MODIFIED', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'EXPIRED', 'UNKNOWN'],
  MODIFIED: ['PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'EXPIRED', 'MODIFY_ATTEMPTED', 'CANCEL_ATTEMPTED'],
  CANCEL_ATTEMPTED: ['CANCELLED', 'PARTIALLY_FILLED', 'FILLED', 'EXPIRED', 'UNKNOWN'],
  UNKNOWN: ['RECONCILED_PRESENT', 'RECONCILED_ABSENT'],
  RECONCILED_PRESENT: ['ACKNOWLEDGED', 'PARTIALLY_FILLED', 'FILLED', 'REJECTED', 'CANCELLED', 'EXPIRED'],
  FILLED: [],
  REJECTED: [],
  CANCELLED: [],
  EXPIRED: [],
  RECONCILED_ABSENT: [],
  NEVER_SENT: [],
};

/** A working order (G38 counts these for exits): every state with a way out but NEVER_SENT's source. */
export const WORKING_STATES: readonly JournalState[] = [
  'RESERVED',
  'SEND_ATTEMPTED',
  'ACKNOWLEDGED',
  'PARTIALLY_FILLED',
  'MODIFY_ATTEMPTED',
  'MODIFIED',
  'CANCEL_ATTEMPTED',
  'UNKNOWN',
  'RECONCILED_PRESENT',
];

/** States the follow pass reads the broker for: sent, not final, not UNKNOWN. */
export const FOLLOWED_STATES: readonly JournalState[] = ['ACKNOWLEDGED', 'PARTIALLY_FILLED', 'MODIFY_ATTEMPTED', 'MODIFIED', 'CANCEL_ATTEMPTED', 'RECONCILED_PRESENT'];

export function isTransition(from: JournalState, to: JournalState): boolean {
  return JOURNAL_TRANSITIONS[from].includes(to);
}

/**
 * Moves one journal row from `from` to `to` with its evidence. Refuses a pair outside the
 * table (JOURNAL_TRANSITION_INVALID) before it writes; raises JOURNAL_STATE_CONFLICT when
 * the update touches no row (another writer moved it, or it was never in `from`).
 */
export async function settle(tx: Tx, accountId: AccountId, clientOrderId: string, from: JournalState, to: JournalState, evidence: Record<string, unknown>): Promise<void> {
  if (!isTransition(from, to)) throw new GranivanError('JOURNAL_TRANSITION_INVALID', `${from} to ${to} is not a journal transition`);
  const moved = await ExecutorRepository.moveState(tx, accountId, clientOrderId, from, to, canonicalJsonText(evidence));
  if (!moved) throw new GranivanError('JOURNAL_STATE_CONFLICT', `no journal row was in ${from}`);
}

/**
 * The broker's word for an order, as a journal state (G8: only a broker record moves one).
 * PENDING_CANCEL is still working; REPLACED (Alpaca) ends this id's life as cancelled.
 */
export function stateOfBrokerStatus(status: string): JournalState | null {
  switch (status) {
    case 'NEW':
    case 'ACCEPTED':
    case 'PENDING_REPLACE':
    case 'PENDING_CANCEL':
      return 'ACKNOWLEDGED';
    case 'PARTIALLY_FILLED':
      return 'PARTIALLY_FILLED';
    case 'FILLED':
      return 'FILLED';
    case 'CANCELED':
    case 'REPLACED':
      return 'CANCELLED';
    case 'REJECTED':
      return 'REJECTED';
    case 'EXPIRED':
      return 'EXPIRED';
    default:
      return null;
  }
}

/**
 * The path from a sent state to the broker's state, one hop at a time through the table
 * (for example SEND_ATTEMPTED → ACKNOWLEDGED → FILLED is one hop: SEND_ATTEMPTED → FILLED is
 * itself a pair). Null when there is none, or when the row is already there.
 */
export function pathTo(from: JournalState, to: JournalState): readonly JournalState[] | null {
  if (from === to) return null;
  if (isTransition(from, to)) return [to];
  if (from === 'UNKNOWN' && isTransition('RECONCILED_PRESENT', to)) return ['RECONCILED_PRESENT', to];
  if (from === 'UNKNOWN' && to === 'RECONCILED_PRESENT') return ['RECONCILED_PRESENT'];
  return null;
}
