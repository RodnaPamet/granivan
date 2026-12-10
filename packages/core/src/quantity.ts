/**
 * Quantity<U> (Step 0b2, G1): a signed integer count of contracts or shares, bigint,
 * within ±(2^63 − 1). Its Python twin is granivan_core.quantity.
 *
 * Serialised as a scale-0 decimal string ("2", "-1", "0"); the unit is not serialised,
 * the schema field states it and parse takes it. A fraction is refused, for options and
 * for shares: "2.5" is QUANTITY_FRACTIONAL, and "2.0" is QUANTITY_INVALID (an integer,
 * but not canonical).
 */
import type { invariant } from './currency.ts';
import { primitiveOrThrow } from './decimal.ts';
import { assertDecimalString, type DecimalString } from './decimal-string.ts';

export const QUANTITY_INVALID = 'QUANTITY_INVALID';
export const QUANTITY_FRACTIONAL = 'QUANTITY_FRACTIONAL';
export const QUANTITY_UNIT_MISMATCH = 'QUANTITY_UNIT_MISMATCH';
export const QUANTITY_OUT_OF_RANGE = 'QUANTITY_OUT_OF_RANGE';

export const QUANTITY_UNITS = ['CONTRACT', 'SHARE'] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];
export const QUANTITY_MAX = 2n ** 63n - 1n;

export type QuantityErrorCode = typeof QUANTITY_INVALID | typeof QUANTITY_FRACTIONAL | typeof QUANTITY_UNIT_MISMATCH | typeof QUANTITY_OUT_OF_RANGE;

export class QuantityError extends Error {
  readonly code: QuantityErrorCode;

  constructor(code: QuantityErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'QuantityError';
    this.code = code;
  }
}

export function isQuantityUnit(value: unknown): value is QuantityUnit {
  return typeof value === 'string' && (QUANTITY_UNITS as readonly string[]).includes(value);
}

function checkRange(n: bigint): bigint {
  if (n > QUANTITY_MAX || n < -QUANTITY_MAX) throw new QuantityError(QUANTITY_OUT_OF_RANGE, `${n}`);
  return n;
}

export class Quantity<U extends QuantityUnit> {
  readonly unit: U;
  readonly count: bigint;
  declare readonly [invariant]: (u: U) => U;
  readonly #brand = true;

  private constructor(unit: U, count: bigint) {
    this.unit = unit;
    this.count = count;
  }

  static isQuantity(value: unknown): value is Quantity<QuantityUnit> {
    return typeof value === 'object' && value !== null && #brand in value;
  }

  private static make<U extends QuantityUnit>(unit: U, n: bigint): Quantity<U> {
    if (!isQuantityUnit(unit)) throw new QuantityError(QUANTITY_INVALID, `${JSON.stringify(unit)} is not a quantity unit`);
    if (typeof n !== 'bigint') throw new QuantityError(QUANTITY_INVALID, 'a count is a bigint');
    return new Quantity(unit, checkRange(n));
  }

  static contracts(n: bigint): Quantity<'CONTRACT'> {
    return Quantity.make('CONTRACT', n);
  }

  static shares(n: bigint): Quantity<'SHARE'> {
    return Quantity.make('SHARE', n);
  }

  /** A scale-0 decimal string. The grammar first (DECIMAL_STRING_INVALID), then the fraction, then the range. */
  static parse<U extends QuantityUnit>(unit: U, text: unknown): Quantity<U> {
    const s = assertDecimalString(text);
    const dot = s.indexOf('.');
    if (dot >= 0) {
      const integral = /^0+$/.test(s.slice(dot + 1));
      throw new QuantityError(integral ? QUANTITY_INVALID : QUANTITY_FRACTIONAL, `${s} is not a whole count written as one`);
    }
    return Quantity.make(unit, BigInt(s));
  }

  private same(o: Quantity<U>): void {
    if (this.unit !== o.unit) throw new QuantityError(QUANTITY_UNIT_MISMATCH, `${this.unit} against ${o.unit}`);
  }

  plus(o: Quantity<U>): Quantity<U> {
    this.same(o);
    return new Quantity(this.unit, checkRange(this.count + o.count));
  }

  minus(o: Quantity<U>): Quantity<U> {
    this.same(o);
    return new Quantity(this.unit, checkRange(this.count - o.count));
  }

  negated(): Quantity<U> {
    return new Quantity(this.unit, -this.count);
  }

  abs(): Quantity<U> {
    return new Quantity(this.unit, this.count < 0n ? -this.count : this.count);
  }

  /** A combination leg's ratio. */
  timesRatio(ratio: bigint): Quantity<U> {
    if (typeof ratio !== 'bigint') throw new QuantityError(QUANTITY_INVALID, 'a ratio is a bigint');
    return new Quantity(this.unit, checkRange(this.count * ratio));
  }

  compare(o: Quantity<U>): -1 | 0 | 1 {
    this.same(o);
    return this.count < o.count ? -1 : this.count > o.count ? 1 : 0;
  }

  equals(o: Quantity<U>): boolean {
    return this.compare(o) === 0;
  }

  sign(): -1 | 0 | 1 {
    return this.count < 0n ? -1 : this.count > 0n ? 1 : 0;
  }

  isZero(): boolean {
    return this.count === 0n;
  }

  toCanonical(): DecimalString {
    return this.count.toString() as DecimalString;
  }

  toJSON(): DecimalString {
    return this.toCanonical();
  }

  [Symbol.toPrimitive](hint: string): string {
    return primitiveOrThrow(hint, 'Quantity', () => this.toCanonical());
  }
}
