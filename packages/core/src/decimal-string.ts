/**
 * The decimal-string grammar for money, prices, quantities, rates and implied
 * volatility in every hashed object (architecture §4.1, G1). Identical in py/core
 * (granivan_core.decimal_string).
 *
 *   -?(0|[1-9][0-9]*)(\.[0-9]+)?
 *
 * No exponent, no leading plus, no leading zeros, no trailing dot, ASCII digits only.
 * A negative zero ("-0", "-0.00") is refused: it would be a second spelling, and so
 * a second content id, of the value zero.
 *
 * The scale (how many fraction digits, whether trailing zeros are kept) is fixed per
 * type; Step 0b2 defines the types. This module is only the grammar.
 */

export const DECIMAL_STRING_INVALID = 'DECIMAL_STRING_INVALID';

/**
 * The grammar minus negative zero, written without look-around so that every regex
 * engine reading the emitted JSON Schema (pydantic's Rust engine, Swift) accepts it.
 * A negative value either has a non-zero integer part, or a zero integer part and at
 * least one non-zero fraction digit.
 */
export const DECIMAL_STRING_PATTERN =
  '^((0|[1-9][0-9]*)(\\.[0-9]+)?|-([1-9][0-9]*(\\.[0-9]+)?|0\\.[0-9]*[1-9][0-9]*))$';

export const DECIMAL_STRING_RE = new RegExp(DECIMAL_STRING_PATTERN);

export class DecimalStringError extends Error {
  readonly code = DECIMAL_STRING_INVALID;

  constructor(value: unknown) {
    super(`${DECIMAL_STRING_INVALID}: ${JSON.stringify(typeof value === 'string' ? value : String(value))} is not a decimal string`);
    this.name = 'DecimalStringError';
  }
}

export function isDecimalString(value: unknown): value is string {
  return typeof value === 'string' && DECIMAL_STRING_RE.test(value);
}

export function assertDecimalString(value: unknown): string {
  if (!isDecimalString(value)) throw new DecimalStringError(value);
  return value;
}
