// A chain is an account's (its account_id, a lowercase UUID v4 drawn by the database) or
// the binding's 'system' chain. Never a broker account number (G37).
import { LedgerError } from './codes.ts';

export const SYSTEM_CHAIN = 'system';
declare const chainBrand: unique symbol;
export type ChainId = string & { readonly [chainBrand]: true };

export const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isChainId(v: unknown): v is ChainId {
  return typeof v === 'string' && (v === SYSTEM_CHAIN || UUID_V4_RE.test(v));
}

export function parseChainId(v: unknown): ChainId {
  if (!isChainId(v)) throw new LedgerError('LEDGER_ARGUMENT_INVALID', 'a chain id is "system" or a lowercase UUID v4');
  return v;
}

export const systemChain = SYSTEM_CHAIN as ChainId;
