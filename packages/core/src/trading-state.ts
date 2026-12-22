/**
 * The trading-state rule (Step 1d item 6a; architecture §5.3, §5.5): one pure function over
 * the result of the trigger read (packages/db's TradingTriggerRepository). Step 1d is the
 * first step that reads it; Step 1e adds the Executor's triggers and Step 1g completes §5.
 *
 * - No held trigger reads ACTIVE.
 * - The state is the highest one held, ACTIVE < REDUCING < HALTED. HALTED is the owner's
 *   state only (§5.3): only the trigger code `HALT` sets it; every other trigger, of any
 *   scope, sets REDUCING (§5.5: "Every automatic trigger sets REDUCING, plus FROZEN where
 *   listed"). A structure-scoped trigger also freezes its structure.
 * - A read that failed reads HALTED (§5.3: "State that cannot be read reads as HALTED").
 */

export const TRADING_STATE_ORDER = ['ACTIVE', 'REDUCING', 'HALTED'] as const;
export type TradingState = (typeof TRADING_STATE_ORDER)[number];

/** The one trigger code that sets HALTED (the owner's HALT, OD-07; Step 1g writes it). */
export const HALT_TRIGGER_CODE = 'HALT';

export interface HeldTrigger {
  readonly code: string;
  readonly scope: 'ACCOUNT' | 'STRUCTURE';
  readonly structureId: string | null;
}

export type TriggerRead = { readonly ok: true; readonly held: readonly HeldTrigger[] } | { readonly ok: false };

export interface TradingStateReading {
  readonly state: TradingState;
  /** The held codes, sorted, each once; empty for ACTIVE and for a failed read. */
  readonly held: readonly string[];
  /** The structures a held structure-scoped trigger freezes. */
  readonly frozen: readonly string[];
  readonly readFailed: boolean;
}

const rank = (s: TradingState): number => TRADING_STATE_ORDER.indexOf(s);

export function tradingStateOf(read: TriggerRead): TradingStateReading {
  if (!read.ok) return { state: 'HALTED', held: [], frozen: [], readFailed: true };
  let state: TradingState = 'ACTIVE';
  for (const t of read.held) {
    const sets: TradingState = t.code === HALT_TRIGGER_CODE ? 'HALTED' : 'REDUCING';
    if (rank(sets) > rank(state)) state = sets;
  }
  const held = [...new Set(read.held.map((t) => t.code))].sort();
  const frozen = [...new Set(read.held.filter((t) => t.scope === 'STRUCTURE' && t.structureId !== null).map((t) => t.structureId as string))].sort();
  return { state, held, frozen, readFailed: false };
}

/** §5.4: a new entry is allowed only while ACTIVE. */
export function allowsNewEntry(state: TradingState): boolean {
  return state === 'ACTIVE';
}

/**
 * §5.4 as one table (Step 1g item 9): what each state allows. The Executor's entry and exit
 * paths and its cancel of working entries read it, through `allows`; nothing else decides.
 * FROZEN is per structure and SEND_BLOCKED is the Executor's own precondition, so each is a
 * column beside the account's state. `false` is "no"; the resting profit-take is the
 * broker's, so it has no row here (nothing the Executor does touches it on a state change).
 */
export const STATE_ACTIONS = ['NEW_ENTRY', 'AUTOMATIC_EXIT', 'RECONCILER_PROFIT_TAKE', 'CANCEL_WORKING_ENTRY', 'OWNER_CLOSE', 'FLATTEN'] as const;
export type StateAction = (typeof STATE_ACTIONS)[number];
export const STATE_COLUMNS = ['ACTIVE', 'REDUCING', 'HALTED', 'FROZEN', 'SEND_BLOCKED'] as const;
export type StateColumn = (typeof STATE_COLUMNS)[number];

export const STATE_ALLOWS: { readonly [A in StateAction]: { readonly [C in StateColumn]: boolean } } = Object.freeze({
  NEW_ENTRY: { ACTIVE: true, REDUCING: false, HALTED: false, FROZEN: false, SEND_BLOCKED: false },
  AUTOMATIC_EXIT: { ACTIVE: true, REDUCING: true, HALTED: false, FROZEN: false, SEND_BLOCKED: false },
  RECONCILER_PROFIT_TAKE: { ACTIVE: true, REDUCING: true, HALTED: false, FROZEN: false, SEND_BLOCKED: false },
  CANCEL_WORKING_ENTRY: { ACTIVE: true, REDUCING: true, HALTED: true, FROZEN: true, SEND_BLOCKED: false },
  OWNER_CLOSE: { ACTIVE: true, REDUCING: true, HALTED: true, FROZEN: true, SEND_BLOCKED: false },
  FLATTEN: { ACTIVE: true, REDUCING: true, HALTED: true, FROZEN: true, SEND_BLOCKED: false },
});

/**
 * Whether `action` may run: the account's state, whether its structure is FROZEN (an entry has
 * none yet) and whether the sender is SEND_BLOCKED. Every column that applies must allow it.
 */
export function allows(action: StateAction, p: { readonly state: TradingState; readonly frozen: boolean; readonly sendBlocked: boolean }): boolean {
  const row = STATE_ALLOWS[action];
  return row[p.state] && (!p.frozen || row.FROZEN) && (!p.sendBlocked || row.SEND_BLOCKED);
}

/**
 * §5.5's triggers as built through Step 1g: each code, what sets it and the state it sets.
 * Every one but HALT sets REDUCING (`tradingStateOf`); SEND_BLOCKED is a flag of the Executor's
 * process, not a row, so it is not here. A step that wires a trigger adds its row.
 */
export const TRIGGER_CATALOG = Object.freeze({
  HALT: { sets: 'HALTED', heldBy: 'executor (the owner: sentinel or owner_command row)' },
  ORDER_OUTCOME_UNKNOWN: { sets: 'REDUCING', heldBy: 'executor' },
  RECONCILIATION_BREAK: { sets: 'REDUCING', heldBy: 'executor (reconciler)' },
  BROKER_EVENT: { sets: 'REDUCING', heldBy: 'executor (reconciler)' },
  HARD_CAP_EXCEEDED: { sets: 'REDUCING', heldBy: 'executor' },
  LEDGER_UNWRITABLE: { sets: 'REDUCING', heldBy: 'executor' },
  CALENDAR_NOT_COVERED: { sets: 'REDUCING', heldBy: 'worker' },
  DATA_STALE: { sets: 'REDUCING', heldBy: 'worker' },
  CLOCK_SKEW: { sets: 'REDUCING', heldBy: 'executor' },
} as const satisfies Record<string, { sets: TradingState; heldBy: string }>);
export type TriggerCode = keyof typeof TRIGGER_CATALOG;
