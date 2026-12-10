/**
 * Price<C> (Step 0b2, G1, G2): a decimal at a stated scale with its currency. Its
 * Python twin is granivan_core.price.
 *
 * The scale is part of the value. On the wire it is stated by the string itself
 * ({"currency": "USD", "price": "1.250"} has scale 3) and kept, so a parse and write
 * round trip is byte-exact; two prices of different scales compare equal by value.
 * Signed prices are allowed (a combination's net price). There is no Price × Quantity
 * and no method that returns Money: notional() in contract-id.ts is the only way from a
 * price to money (G2).
 */
import { CURRENCY_UNKNOWN, CurrencyError, assertSameCurrency, isCurrency, type Currency, type invariant } from './currency.ts';
import { DECIMAL_MAX_SCALE, Dec, primitiveOrThrow, type RoundingMode } from './decimal.ts';
import type { DecimalString } from './decimal-string.ts';

export const PRICE_INVALID = 'PRICE_INVALID';
export const PRICE_SCALE_INVALID = 'PRICE_SCALE_INVALID';

declare const priceTextBrand: unique symbol;
/** A price's text: a DecimalString that Money.parseAmount does not accept. */
export type PriceText = DecimalString & { readonly [priceTextBrand]: true };

export class PriceError extends Error {
  readonly code: typeof PRICE_INVALID | typeof PRICE_SCALE_INVALID;

  constructor(code: typeof PRICE_INVALID | typeof PRICE_SCALE_INVALID, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'PriceError';
    this.code = code;
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

function checkScale(value: Dec, scale: unknown): number {
  if (typeof scale !== 'number' || !Number.isInteger(scale) || scale < 0 || scale > DECIMAL_MAX_SCALE || value.fractionDigits() > scale) {
    throw new PriceError(PRICE_SCALE_INVALID, `${value} at scale ${String(scale)}`);
  }
  return scale;
}

export class Price<C extends Currency> {
  readonly currency: C;
  readonly value: Dec;
  readonly scale: number;
  declare readonly [invariant]: (c: C) => C;
  readonly #brand = true;

  private constructor(currency: C, value: Dec, scale: number) {
    this.currency = currency;
    this.value = value;
    this.scale = scale;
  }

  static isPrice(value: unknown): value is AnyPrice {
    return typeof value === 'object' && value !== null && #brand in value;
  }

  static of<C extends Currency>(currency: C, value: Dec, scale: number): Price<C> {
    if (!isCurrency(currency)) throw new CurrencyError(CURRENCY_UNKNOWN, `${JSON.stringify(currency)} is not a known currency`);
    if (!Dec.isDec(value)) throw new PriceError(PRICE_INVALID, 'the value must be a Dec');
    return new Price(currency, value, checkScale(value, scale));
  }

  /**
   * {"currency", "price"}, strict keys; the scale is the string's fraction digits. In
   * order: the shape (PRICE_INVALID), the currency (CURRENCY_UNKNOWN), the decimal
   * (Dec.parse's codes), the stated scale (PRICE_SCALE_INVALID).
   */
  static parse(json: unknown): AnyPrice {
    if (!isPlainObject(json)) throw new PriceError(PRICE_INVALID, 'a price is an object {"currency", "price"}');
    const keys = Object.keys(json).sort();
    if (keys.length !== 2 || keys[0] !== 'currency' || keys[1] !== 'price' || typeof json.currency !== 'string' || typeof json.price !== 'string') {
      throw new PriceError(PRICE_INVALID, 'a price has exactly the string members "currency" and "price"');
    }
    if (!isCurrency(json.currency)) throw new CurrencyError(CURRENCY_UNKNOWN, `${JSON.stringify(json.currency)} is not a known currency`);
    const text = json.price;
    const value = Dec.parse(text);
    const dot = text.indexOf('.');
    const scale = dot < 0 ? 0 : text.length - dot - 1;
    return new Price(json.currency, value, checkScale(value, scale)) as AnyPrice;
  }

  static parseAs<C extends Currency>(currency: C, json: unknown): Price<C> {
    const p = Price.parse(json);
    assertSameCurrency(currency, p.currency);
    return p as unknown as Price<C>;
  }

  /** The sum at the larger of the two scales. */
  plus(o: Price<C>): Price<C> {
    assertSameCurrency(this.currency, o.currency);
    const v = this.value.plus(o.value);
    return new Price(this.currency, v, checkScale(v, Math.max(this.scale, o.scale)));
  }

  minus(o: Price<C>): Price<C> {
    assertSameCurrency(this.currency, o.currency);
    const v = this.value.minus(o.value);
    return new Price(this.currency, v, checkScale(v, Math.max(this.scale, o.scale)));
  }

  negated(): Price<C> {
    return new Price(this.currency, this.value.negated(), this.scale);
  }

  abs(): Price<C> {
    return new Price(this.currency, this.value.abs(), this.scale);
  }

  /** price × factor, rounded once to `scale` by `mode`. */
  times(factor: Dec, scale: number, mode: RoundingMode): Price<C> {
    const v = this.value.times(factor).roundTo(scale, mode);
    return new Price(this.currency, v, checkScale(v, scale));
  }

  /** The same price at another scale, rounded once by `mode` if it needs fewer digits. */
  rescaled(scale: number, mode: RoundingMode): Price<C> {
    const v = this.value.roundTo(scale, mode);
    return new Price(this.currency, v, checkScale(v, scale));
  }

  compare(o: Price<C>): -1 | 0 | 1 {
    assertSameCurrency(this.currency, o.currency);
    return this.value.compare(o.value);
  }

  /** By value: 1.25 equals 1.250. */
  equals(o: Price<C>): boolean {
    return this.compare(o) === 0;
  }

  sign(): -1 | 0 | 1 {
    return this.value.sign();
  }

  isZero(): boolean {
    return this.value.isZero();
  }

  /** The value at its stated scale: "1.250". */
  text(): PriceText {
    return this.value.toFixed(this.scale) as PriceText;
  }

  toCanonical(): { currency: C; price: DecimalString } {
    return { currency: this.currency, price: this.text() };
  }

  toJSON(): { currency: C; price: DecimalString } {
    return this.toCanonical();
  }

  [Symbol.toPrimitive](hint: string): string {
    return primitiveOrThrow(hint, 'Price', () => this.text());
  }
}

export type AnyPrice = { [K in Currency]: Price<K> }[Currency];
