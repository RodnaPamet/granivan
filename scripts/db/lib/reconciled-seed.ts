// The dev stack's reconciled records (Step 1c item 1): until the Reconciler of Step 1e2
// writes reconciled_state, the dev stack's setup seeds one row from its recorded day, as the
// executor (the only role that may write the table, §3.4). Pure parts here;
// scripts/db/seed-reconciled-state.ts runs them.
//
// The body is the day's seeded account and positions as the broker would report them, with
// no working order, stamped at the day's replay start; it never carries the account
// reference or any account number (G37): the ReconciledStateBody schema has no field for one.
import { canonicalJsonText } from '../../../packages/core/src/canonical-json.ts';
import { ReconciledStateBody } from '../../../packages/core/schemas/snapshot.ts';
import { ArgsError, parseArgs, port, required } from './args.ts';
import { secretFileName, tradingDatabase } from '../../../packages/db/src/roles.ts';
import { join } from 'node:path';

export const ARGS_CODE = 'RECONCILED_SEED_ARGS_INVALID';

export class ReconciledSeedRefusal extends Error {
  readonly code: 'RECONCILED_SEED_DAY_INVALID' | 'RECONCILED_SEED_NO_ACCOUNT';
  constructor(code: ReconciledSeedRefusal['code'], detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'ReconciledSeedRefusal';
    this.code = code;
  }
}

export interface ReconciledSeedArgs {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly alias: string;
  readonly dayFile: string;
  /** The executor's password file, <secrets-dir>/db-executor-paper. */
  readonly executorPasswordFile: string;
}

export function parseReconciledSeedArgs(argv: readonly string[]): ReconciledSeedArgs {
  const { values } = parseArgs(argv, { values: ['host', 'port', 'secrets-dir', 'alias', 'day-file'], flags: [] }, ARGS_CODE);
  return {
    host: required(values, 'host', ARGS_CODE),
    port: port(required(values, 'port', ARGS_CODE), ARGS_CODE),
    database: tradingDatabase('paper'),
    alias: required(values, 'alias', ARGS_CODE),
    dayFile: required(values, 'day-file', ARGS_CODE),
    executorPasswordFile: join(required(values, 'secrets-dir', ARGS_CODE), secretFileName('executor', 'paper')),
  };
}

const obj = (v: unknown): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new ReconciledSeedRefusal('RECONCILED_SEED_DAY_INVALID', 'the day file does not have a seed object');
  return v as Record<string, unknown>;
};

/** The canonical body of the reconciled row from a parsed recorded day. */
export function reconciledBodyFromDay(day: unknown, broker: 'alpaca' | 'ibkr'): string {
  const d = obj(day);
  const seed = obj(d['seed']);
  const account = obj(seed['account']);
  const positions = Array.isArray(seed['positions']) ? (seed['positions'] as unknown[]) : [];
  const body = {
    schema_version: 1,
    broker,
    broker_as_of: d['start'],
    account: { currency: account['currency'], cash: account['cash'], net_liquidation: account['net_liquidation'], options_buying_power: account['options_buying_power'] },
    positions: positions.map((p) => {
      const o = obj(p);
      return { contract: o['contract'], quantity: o['quantity'], average_price: o['average_price'] };
    }),
    open_orders: [],
  };
  const parsed = ReconciledStateBody.safeParse(body);
  if (!parsed.success) throw new ReconciledSeedRefusal('RECONCILED_SEED_DAY_INVALID', 'the seeded account and positions do not form a reconciled body');
  return canonicalJsonText(parsed.data);
}

export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/** Appends one row for the account behind the alias; returns its account_id. */
export async function appendReconciledState(db: Queryable, alias: string, stateId: string, body: string): Promise<string> {
  const { rows } = await db.query("SELECT account_id FROM account WHERE alias = $1 AND binding = 'PAPER'", [alias]);
  const accountId = rows[0]?.['account_id'];
  if (rows.length !== 1 || typeof accountId !== 'string') throw new ReconciledSeedRefusal('RECONCILED_SEED_NO_ACCOUNT', `no paper account row with the alias ${alias}`);
  await db.query('INSERT INTO reconciled_state (state_id, account_id, body) VALUES ($1::uuid, $2, $3)', [stateId, accountId, body]);
  return accountId;
}

export { ArgsError };
