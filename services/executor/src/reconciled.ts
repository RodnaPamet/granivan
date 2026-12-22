// The reconciled structures an exit is checked against (Step 1e item 10; §6.4.5 point 1 to 3).
// The Reconciler is Step 1e2's: until it runs, no structure is broker-reconciled, so the
// production port answers none and every exit is refused EXIT_RECON_STALE (the check is
// built; its input arrives with 1e2). Tests give the port the structures they reconcile.
import type { Instant } from '@granivan/core';
import type { Leg } from '@granivan/core/schemas/broker-contract.ts';
import type { AccountId } from '@granivan/db';
import type { z } from 'zod';

export interface ReconciledStructure {
  /** When the structure was last broker-reconciled (the database clock). */
  readonly reconciledAt: Instant;
  /** Its open legs as held: BUY a long leg, SELL a short one, each with its ratio. */
  readonly openLegs: readonly Pick<z.infer<typeof Leg>, 'contract' | 'side' | 'ratio'>[];
  /** The open quantity, in combinations, as reconciled. */
  readonly openQuantity: string;
}

export interface ReconciledStructures {
  of(accountId: AccountId, structureId: string): Promise<ReconciledStructure | null>;
}

/** Before Step 1e2: nothing is reconciled. */
export const NO_RECONCILER: ReconciledStructures = { of: async () => null };
