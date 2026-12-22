/**
 * The code exit's ExitIntent (Step 1g2 item 1; architecture §4.7, §6.4.5, G5, G38). The one
 * function that builds the ExitIntent of a rule that closes a structure at a price the
 * Executor ladders (EXIT_LADDER): the worker's time exits (TIME, EXPIRY_RULE) and, from the
 * tests and Step 1H-review's drills, a LOSS exit (the skeleton has no loss rule). The
 * profit-take is profit-take.ts's; this writes no second one.
 *
 * From the structure as the Reconciler last attributed it (`reconciliation`):
 *
 * - the legs: every open leg reversed (a long leg, held as BUY, is sold; a short one bought),
 *   its ratio kept, each with position intent CLOSE; one combination (G5);
 * - the quantity: the reconciled open quantity, never the ticket's (§6.4.5); the Executor
 *   caps it again at the open quantity it reconciles before it sends;
 * - price policy EXIT_LADDER (the Executor starts at a fresh VenueQuote's mid and steps toward
 *   the natural), time in force DAY, origin `rules`, no owner command.
 *
 * An empty leg list or a quantity that is not a whole positive number is ARITHMETIC_MISMATCH.
 */
import type { z } from 'zod';
import type { LegContract, Side } from '../schemas/broker-contract.ts';
import type { ExitIntent } from '../schemas/executor.ts';
import { Dec } from './decimal.ts';
import { GranivanError } from './errors.ts';

export interface OpenLeg {
  readonly contract: z.infer<typeof LegContract>;
  /** As held: BUY for a long leg, SELL for a short one. */
  readonly side: z.infer<typeof Side>;
  readonly ratio: number;
}

export interface ClosingIntentInput {
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  readonly structureId: string;
  readonly openLegs: readonly OpenLeg[];
  readonly openQuantity: string;
  readonly reason: 'TIME' | 'EXPIRY_RULE' | 'LOSS';
}

const FLIP = { BUY: 'SELL', SELL: 'BUY' } as const;

export function closingExitIntent(i: ClosingIntentInput): ExitIntent {
  if (i.openLegs.length === 0) throw new GranivanError('ARITHMETIC_MISMATCH', 'a structure to close has open legs');
  const quantity = Dec.parse(i.openQuantity);
  if (quantity.sign() <= 0 || !quantity.isInteger()) throw new GranivanError('ARITHMETIC_MISMATCH', 'the open quantity is a whole positive number');
  return {
    schema_version: 1,
    binding: i.binding,
    account_alias: i.accountAlias,
    structure_id: i.structureId,
    reason: i.reason,
    legs: i.openLegs.map((l) => ({ contract: l.contract, side: FLIP[l.side], ratio: l.ratio, position_intent: 'CLOSE' as const })),
    quantity: i.openQuantity,
    price_policy: 'EXIT_LADDER',
    time_in_force: 'DAY',
    origin: 'rules',
    owner_command_hash: null,
  };
}
