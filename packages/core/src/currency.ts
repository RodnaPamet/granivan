/**
 * The closed set of currencies (Step 0b2, G1) and the two errors every currency-typed
 * value shares. A new currency is a change to this union and to CURRENCY_SCALE, never
 * a string accepted at run time.
 */
export const CURRENCIES = ['USD', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];

/** Fraction digits of the minor unit. */
export const CURRENCY_SCALE: { readonly [K in Currency]: 2 } = { USD: 2, EUR: 2 };

export const CURRENCY_UNKNOWN = 'CURRENCY_UNKNOWN';
export const CURRENCY_MISMATCH = 'CURRENCY_MISMATCH';

export class CurrencyError extends Error {
  readonly code: typeof CURRENCY_UNKNOWN | typeof CURRENCY_MISMATCH;

  constructor(code: typeof CURRENCY_UNKNOWN | typeof CURRENCY_MISMATCH, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'CurrencyError';
    this.code = code;
  }
}

export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value);
}

export function assertSameCurrency(a: Currency, b: Currency): void {
  if (a !== b) throw new CurrencyError(CURRENCY_MISMATCH, `${a} against ${b}`);
}

/** Makes a class generic in C invariant in C, so Money<'USD'> does not widen to Money<Currency>. */
export declare const invariant: unique symbol;
