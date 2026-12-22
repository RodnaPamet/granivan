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
