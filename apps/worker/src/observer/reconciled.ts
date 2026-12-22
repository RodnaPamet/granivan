// The account's own records, read through the one reconciled-records interface (Step 1c
// item 1; §3.5, licence OWN): the latest reconciled_state row of the account the worker's
// configuration names by alias. The Reconciler of Step 1e2 writes it; until then tests and
// the dev-stack seed do. The worker never reads an account, position or order from a broker
// service. A missing account, a missing row or a body out of shape is a missing input
// (SNAPSHOT_INPUT_MISSING), never an empty account (G18).
import { GranivanError, Instant, contentId, parseJson } from '@granivan/core';
import { ReconciledStateBody, type ReconciledStateBody as ReconciledStateBodyType } from '@granivan/core/schemas/snapshot.ts';
import { AccountRepository, ReconciledStateRepository, type AccountId, type Tx } from '@granivan/db';

export const RECONCILED_STATE_DOMAIN = 'granivan.reconciled-state/1';

export interface ReconciledRecords {
  readonly body: ReconciledStateBodyType;
  /** The broker reads the reconciliation compared (event time). */
  readonly eventTime: Instant;
  /** When the row was written, by the database clock (receipt time). */
  readonly receiptTime: Instant;
}

const missing = (what: string): GranivanError => new GranivanError('SNAPSHOT_INPUT_MISSING', what);

/** The account id behind the alias, on this binding; never the broker account number (G37). */
export async function accountIdOf(tx: Tx, alias: string, binding: 'paper' | 'live'): Promise<AccountId> {
  const want = binding === 'live' ? 'LIVE' : 'PAPER';
  const found = (await AccountRepository.listVisible(tx)).find((a) => a.alias === alias && a.binding === want);
  if (found === undefined) throw missing(`the account ${alias}: no account row of this binding`);
  return found.accountId;
}

export async function readReconciled(tx: Tx, accountId: AccountId): Promise<ReconciledRecords> {
  const row = await ReconciledStateRepository.latest(tx, accountId);
  if (row === null) throw missing('the reconciled records: the account has none');
  let json: unknown;
  try {
    json = parseJson(row.body);
  } catch {
    throw missing('the reconciled records: the body is not JSON');
  }
  if (contentId(RECONCILED_STATE_DOMAIN, json) !== row.bodyHash) throw missing('the reconciled records: the body does not hash to its body_hash');
  const parsed = ReconciledStateBody.safeParse(json);
  if (!parsed.success) throw missing('the reconciled records: the body fails its schema');
  return {
    body: parsed.data,
    eventTime: Instant.parse(parsed.data.broker_as_of),
    receiptTime: Instant.fromEpochMillis(row.reconciledAt.getTime()),
  };
}
