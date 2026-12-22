// The reconciled_state repository (Step 1c, item 1; §3.5). One interface over the
// account's reconciled records: the Reconciler (executor, Step 1e2) appends, the Observer
// (worker) reads the latest row. executor holds INSERT on three columns and no SELECT, so
// the insert is a parameterised $executeRaw with no RETURNING; worker holds SELECT only.
// The body is stored as canonical JSON text, so body_hash is its content id
// (granivan.reconciled-state/1), set by the database with reconciled_at.
import { canonicalJsonText } from '@granivan/core';
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';
import type { JsonObject } from './owner-command.ts';

export interface ReconciledStateInput {
  /** A fresh randomUUID() from the caller. */
  readonly stateId: string;
  readonly accountId: AccountId;
  /** A ReconciledStateBody value (packages/core/schemas/snapshot.ts); stored canonical. */
  readonly body: JsonObject;
}

export interface ReconciledStateRow {
  readonly stateId: string;
  readonly accountId: AccountId;
  /** The database clock at the insert: the records' receipt time. */
  readonly reconciledAt: Date;
  /** Canonical JSON text, as written. */
  readonly body: string;
  readonly bodyHash: string;
}

export const ReconciledStateRepository = {
  async append(tx: Tx, input: ReconciledStateInput): Promise<void> {
    const body = canonicalJsonText(input.body);
    const written = await tx.$executeRaw`INSERT INTO reconciled_state (state_id, account_id, body)
      VALUES (${input.stateId}::uuid, ${input.accountId}, ${body})`;
    if (written !== 1) throw new DbError('RECONCILED_STATE_NOT_WRITTEN', `the insert wrote ${written} rows`);
  },

  /** The account's latest reconciled row, or null when it has none. */
  async latest(tx: Tx, accountId: AccountId): Promise<ReconciledStateRow | null> {
    const rows = await tx.reconciledState.findMany({
      where: { accountId },
      select: { stateId: true, accountId: true, reconciledAt: true, body: true, bodyHash: true },
      orderBy: [{ reconciledAt: 'desc' }, { stateId: 'desc' }],
      take: 1,
    });
    const row = rows[0];
    if (row === undefined) return null;
    return { stateId: row.stateId, accountId, reconciledAt: row.reconciledAt, body: row.body, bodyHash: row.bodyHash };
  },
};
