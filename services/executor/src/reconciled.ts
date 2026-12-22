// The reconciled structures an exit is checked against (Step 1e item 10; §6.4.5 points 1 to 3).
// From Step 1e2 the production port reads the Reconciler's latest run of the account
// (`reconciliation`, reconciler.ts): a structure it attributed OPEN is reconciled at that
// run's database time, with its open legs and open quantity. A structure the run found
// IN_FLIGHT, skewed, uneven after a broker event or unattributable, or that the run did not
// name, is not reconciled (EXIT_RECON_STALE). Tests may still give the port their own answer.
import { Instant } from '@granivan/core';
import type { Leg } from '@granivan/core/schemas/broker-contract.ts';
import { ReconcilerRepository, type AccountId, type DbClient } from '@granivan/db';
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

/** Nothing is reconciled (a test's port). */
export const NO_RECONCILER: ReconciledStructures = { of: async () => null };

interface StoredStructure {
  structure_id?: unknown;
  status?: unknown;
  open_legs?: unknown;
  open_quantity?: unknown;
}

/** The Reconciler's latest run, read from the database. */
export function reconciledFromJournal(db: DbClient): ReconciledStructures {
  return {
    async of(accountId, structureId) {
      const row = await db.transaction((tx) => ReconcilerRepository.latestReconciliation(tx, accountId));
      if (row === null) return null;
      const body = JSON.parse(row.body) as { structures?: unknown };
      if (!Array.isArray(body.structures)) return null;
      const s = (body.structures as StoredStructure[]).find((x) => x.structure_id === structureId);
      if (s?.status !== 'OPEN' || !Array.isArray(s.open_legs) || typeof s.open_quantity !== 'string') return null;
      return {
        reconciledAt: Instant.fromEpochMillis(row.reconciledAt.getTime()),
        openLegs: s.open_legs as ReconciledStructure['openLegs'],
        openQuantity: s.open_quantity,
      };
    },
  };
}
