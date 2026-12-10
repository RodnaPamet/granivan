// The opaque account identifier (G37): a version 4 UUID the database draws. Never
// derived from the broker account number, never a hash of it.
import { DbError } from './errors.ts';

declare const accountIdBrand: unique symbol;
export type AccountId = string & { readonly [accountIdBrand]: true };

export const ACCOUNT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function parseAccountId(value: unknown): AccountId {
  if (typeof value !== 'string' || !ACCOUNT_ID_RE.test(value)) {
    throw new DbError('ACCOUNT_ID_INVALID', `${JSON.stringify(value)} is not a lowercase version 4 UUID`);
  }
  return value as AccountId;
}
