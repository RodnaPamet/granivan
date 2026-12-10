// What a refused statement reports: its SQLSTATE and the granivan code PostgreSQL raised.
import { dbCodeOf, sqlstateOf } from '../../../packages/db/src/errors.ts';

export interface Refusal {
  readonly sqlstate: string | null;
  readonly code: string | null;
  readonly message: string;
}

/** Awaits p and returns how it was refused; throws when it was not. */
export async function refusalOf(p: Promise<unknown>): Promise<Refusal> {
  try {
    await p;
  } catch (err) {
    return { sqlstate: sqlstateOf(err), code: dbCodeOf(err), message: err instanceof Error ? err.message : String(err) };
  }
  throw new Error('the statement was not refused');
}
