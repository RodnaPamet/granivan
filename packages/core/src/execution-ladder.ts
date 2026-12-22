/**
 * The execution ladder (Step 1g item 4; architecture §5.1, D36, D45, G39, G41). One module and
 * one reader: two stored fields per (venue, strategy), the binding and the authority.
 *
 * - An authority the reader does not recognise reads DISABLED, the lowest rung; a binding it
 *   does not recognise reads PAPER. A retired or misspelt rung never reads wider than the
 *   lowest (the reading the port source's write ladder gives a removed rung).
 * - A source constant caps each binding (LADDER_CAPS, pinned by
 *   tests/guards/ladder-caps-cap-paper-at-automatic-and-live-at-disabled.test.ts): PAPER may
 *   reach AUTOMATIC; LIVE stays DISABLED in this phase.
 * - A stored row is the owner-signed LADDER_MOVE itself (owner-command.ts). A row whose
 *   signature does not verify, or which names another account or binding, reads DISABLED.
 * - A move: narrowing (a lower rung) acts at once; widening goes one rung at a time, after
 *   the dwell (`ladder_widen_dwell_s`, a policy key with no code default) since the last
 *   stored move. Both need the owner's signature in this step (only HALT acts unsigned).
 *   The widening hold (OD-63, §15) lands in Step 4h and is not enforced here.
 */
import { LADDER_AUTHORITIES, LADDER_BINDINGS, type LadderAuthority, type LadderBinding } from './owner-command.ts';

/** The highest rung each binding may reach in this phase (owner confirmation 2026-12-12, Step 1R). */
export const LADDER_CAPS: { readonly [B in LadderBinding]: LadderAuthority } = Object.freeze({ PAPER: 'AUTOMATIC', LIVE: 'DISABLED' });

export const rungOf = (a: LadderAuthority): number => LADDER_AUTHORITIES.indexOf(a);

/** The one reading of a stored authority: anything not a rung reads DISABLED. */
export function authorityOf(stored: unknown): LadderAuthority {
  return typeof stored === 'string' && (LADDER_AUTHORITIES as readonly string[]).includes(stored) ? (stored as LadderAuthority) : 'DISABLED';
}

/** The one reading of a stored binding: anything not a binding reads PAPER. */
export function ladderBindingOf(stored: unknown): LadderBinding {
  return typeof stored === 'string' && (LADDER_BINDINGS as readonly string[]).includes(stored) ? (stored as LadderBinding) : 'PAPER';
}

const lower = (a: LadderAuthority, b: LadderAuthority): LadderAuthority => (rungOf(a) <= rungOf(b) ? a : b);

export interface LadderReading {
  readonly binding: LadderBinding;
  /** The stored authority as read, before the cap. */
  readonly stored: LadderAuthority;
  /** What the Executor obeys: the stored authority, capped by its binding, DISABLED for another stack. */
  readonly effective: LadderAuthority;
  /** Why the effective rung is below the stored one, or null. */
  readonly narrowedBy: 'NO_ROW' | 'SIGNATURE' | 'OTHER_STACK' | 'CAP' | null;
}

/**
 * Reads one (venue, strategy)'s ladder for a process of `processBinding`. `row` is null when
 * nothing is stored; `verified` is false when its signature did not verify (G39).
 */
export function readLadder(
  processBinding: 'paper' | 'live',
  row: { readonly verified: boolean; readonly binding: unknown; readonly authority: unknown } | null,
): LadderReading {
  if (row === null) return { binding: 'PAPER', stored: 'DISABLED', effective: 'DISABLED', narrowedBy: 'NO_ROW' };
  const binding = ladderBindingOf(row.binding);
  const stored = authorityOf(row.authority);
  if (!row.verified) return { binding, stored, effective: 'DISABLED', narrowedBy: 'SIGNATURE' };
  if (binding !== processBinding.toUpperCase()) return { binding, stored, effective: 'DISABLED', narrowedBy: 'OTHER_STACK' };
  const effective = lower(stored, LADDER_CAPS[binding]);
  return { binding, stored, effective, narrowedBy: effective === stored ? null : 'CAP' };
}

export type LadderMoveDecision =
  | { readonly ok: true; readonly direction: 'NARROW' | 'WIDEN' | 'SAME' }
  | { readonly ok: false; readonly reason: 'TWO_RUNGS' | 'DWELL' | 'ABOVE_CAP' | 'OTHER_STACK' };

/**
 * Whether a signed move from `current` to `to` may be stored now. `sinceLastMoveMicros` is the
 * database-clock time since the last stored move for this (venue, strategy), null for none.
 */
export function decideLadderMove(p: {
  readonly processBinding: 'paper' | 'live';
  readonly current: LadderReading;
  readonly toBinding: unknown;
  readonly toAuthority: unknown;
  readonly sinceLastMoveMicros: bigint | null;
  readonly dwellMicros: bigint;
}): LadderMoveDecision {
  const toBinding = ladderBindingOf(p.toBinding);
  const to = authorityOf(p.toAuthority);
  if (toBinding !== p.processBinding.toUpperCase()) return to === 'DISABLED' ? { ok: true, direction: 'NARROW' } : { ok: false, reason: 'OTHER_STACK' };
  const from = p.current.effective;
  if (rungOf(to) < rungOf(from)) return { ok: true, direction: 'NARROW' };
  if (rungOf(to) === rungOf(from)) return { ok: true, direction: 'SAME' };
  if (rungOf(to) > rungOf(LADDER_CAPS[toBinding])) return { ok: false, reason: 'ABOVE_CAP' };
  if (rungOf(to) - rungOf(from) > 1) return { ok: false, reason: 'TWO_RUNGS' };
  if (p.sinceLastMoveMicros !== null && p.sinceLastMoveMicros < p.dwellMicros) return { ok: false, reason: 'DWELL' };
  return { ok: true, direction: 'WIDEN' };
}
