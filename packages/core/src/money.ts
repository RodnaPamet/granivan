/**
 * Money<C> and FX (Step 0b2, G1). Its Python twin is granivan_core.money.
 *
 * Money is integer minor units (bigint) with its currency both in its type and in a
 * field. The field and the invariance marker make Money<'USD'> + Money<'EUR'> a compile
 * error (money.type-test.ts); the run-time check throws CURRENCY_MISMATCH for a value
 * that crossed an `any` or JSON boundary. |minor| <= 2^63 − 1, so it fits a PostgreSQL
 * bigint. On the wire: {"amount": "125.00", "currency": "USD"}, the amount at exactly the
 * currency's scale. canonicalJson refuses the instance (it is a class); hash
 * toCanonical().
 *
 * A per-share price is not money: Money.parseAmount does not compile with a Price's
 * text(), and notional() in contract-id.ts is the only way from a price to money (G2).
 * Lesson kept from inflect-compliance's spending-authority (integers, currency beside the
 * amount, a currency change never comparable); its bound was Number.MAX_SAFE_INTEGER,
 * this one is PostgreSQL's.
 */
import { CURRENCY_SCALE, CURRENCY_UNKNOWN, CurrencyError, assertSameCurrency, isCurrency, type Currency, type invariant } from './currency.ts';
import { Dec, primitiveOrThrow, roundQuotient, type RoundingMode } from './decimal.ts';
import { assertDecimalString, type DecimalString } from './decimal-string.ts';
import { Instant } from './instant.ts';
import type { PriceText } from './price.ts';

export const MONEY_INVALID = 'MONEY_INVALID';
export const MONEY_SCALE_INVALID = 'MONEY_SCALE_INVALID';
export const MONEY_OUT_OF_RANGE = 'MONEY_OUT_OF_RANGE';
export const FX_RATE_INVALID = 'FX_RATE_INVALID';

export const MONEY_MAX_MINOR = 2n ** 63n - 1n;

export type MoneyErrorCode = typeof MONEY_INVALID | typeof MONEY_SCALE_INVALID | typeof MONEY_OUT_OF_RANGE;

export class MoneyError extends Error {
  readonly code: MoneyErrorCode;

  constructor(code: MoneyErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'MoneyError';
    this.code = code;
  }
}

/** `never` for a price's text, so a per-share price cannot be read as an amount of money. */
export type NotPriceText<A> = A extends PriceText ? never : A;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

function checkRange(minor: bigint): bigint {
  if (minor > MONEY_MAX_MINOR || minor < -MONEY_MAX_MINOR) throw new MoneyError(MONEY_OUT_OF_RANGE, `${minor} minor units`);
  return minor;
}

function assertCurrency<C extends Currency>(c: C): C;
function assertCurrency(c: unknown): Currency;
function assertCurrency(c: unknown): Currency {
  if (!isCurrency(c)) throw new CurrencyError(CURRENCY_UNKNOWN, `${JSON.stringify(c)} is not a known currency`);
  return c;
}

/** Reads an amount string at exactly `scale` fraction digits into minor units. */
function amountToMinor(text: unknown, scale: number): bigint {
  const s = assertDecimalString(text);
  const dot = s.indexOf('.');
  const fraction = dot < 0 ? '' : s.slice(dot + 1);
  if (fraction.length !== scale) throw new MoneyError(MONEY_SCALE_INVALID, `${s} is not written at scale ${scale}`);
  return checkRange(BigInt(dot < 0 ? s : s.slice(0, dot) + fraction));
}

function minorToAmount(minor: bigint, scale: number): DecimalString {
  return Dec.fromUnscaled(minor, scale).toFixed(scale);
}

export class Money<C extends Currency> {
  readonly currency: C;
  readonly minor: bigint;
  declare readonly [invariant]: (c: C) => C;
  readonly #brand = true;

  private constructor(currency: C, minor: bigint) {
    this.currency = currency;
    this.minor = minor;
  }

  static isMoney(value: unknown): value is AnyMoney {
    return typeof value === 'object' && value !== null && #brand in value;
  }

  static ofMinor<C extends Currency>(currency: C, minor: bigint): Money<C> {
    if (typeof minor !== 'bigint') throw new MoneyError(MONEY_INVALID, 'minor units must be a bigint');
    return new Money(assertCurrency(currency), checkRange(minor));
  }

  static zero<C extends Currency>(currency: C): Money<C> {
    return Money.ofMinor(currency, 0n);
  }

  /** "125.00" in `currency`, at exactly its scale. A Price's text() does not compile here. */
  static parseAmount<C extends Currency, A>(currency: C, amount: NotPriceText<A>): Money<C> {
    const c = assertCurrency(currency);
    return new Money(c, amountToMinor(amount, CURRENCY_SCALE[c]));
  }

  /**
   * {"amount", "currency"}, strict keys. In order: the shape (MONEY_INVALID), the
   * currency (CURRENCY_UNKNOWN), the grammar (DECIMAL_STRING_INVALID), the scale
   * (MONEY_SCALE_INVALID), the range (MONEY_OUT_OF_RANGE).
   */
  static parse(json: unknown): AnyMoney {
    if (!isPlainObject(json)) throw new MoneyError(MONEY_INVALID, 'money is an object {"amount", "currency"}');
    const keys = Object.keys(json).sort();
    if (keys.length !== 2 || keys[0] !== 'amount' || keys[1] !== 'currency' || typeof json.amount !== 'string' || typeof json.currency !== 'string') {
      throw new MoneyError(MONEY_INVALID, 'money has exactly the string members "amount" and "currency"');
    }
    const c = assertCurrency(json.currency);
    return new Money(c, amountToMinor(json.amount, CURRENCY_SCALE[c])) as AnyMoney;
  }

  static parseAs<C extends Currency>(currency: C, json: unknown): Money<C> {
    const m = Money.parse(json);
    assertSameCurrency(currency, m.currency);
    return m as unknown as Money<C>;
  }

  plus(o: Money<C>): Money<C> {
    assertSameCurrency(this.currency, o.currency);
    return new Money(this.currency, checkRange(this.minor + o.minor));
  }

  minus(o: Money<C>): Money<C> {
    assertSameCurrency(this.currency, o.currency);
    return new Money(this.currency, checkRange(this.minor - o.minor));
  }

  negated(): Money<C> {
    return new Money(this.currency, -this.minor);
  }

  abs(): Money<C> {
    return new Money(this.currency, this.minor < 0n ? -this.minor : this.minor);
  }

  timesInteger(n: bigint): Money<C> {
    if (typeof n !== 'bigint') throw new MoneyError(MONEY_INVALID, 'the factor must be a bigint');
    return new Money(this.currency, checkRange(this.minor * n));
  }

  /** round(minor × factor) once, by `mode`, in integers: never a Dec product. */
  scaledBy(factor: Dec, mode: RoundingMode): Money<C> {
    const k = factor.fractionDigits();
    const c = factor.toUnscaled(k);
    return new Money(this.currency, checkRange(roundQuotient(this.minor * c, 10n ** BigInt(k), mode)));
  }

  compare(o: Money<C>): -1 | 0 | 1 {
    assertSameCurrency(this.currency, o.currency);
    return this.minor < o.minor ? -1 : this.minor > o.minor ? 1 : 0;
  }

  /** By value; CURRENCY_MISMATCH across currencies (reading R-M3). */
  equals(o: Money<C>): boolean {
    return this.compare(o) === 0;
  }

  sign(): -1 | 0 | 1 {
    return this.minor < 0n ? -1 : this.minor > 0n ? 1 : 0;
  }

  isZero(): boolean {
    return this.minor === 0n;
  }

  /** The amount at the currency's scale: "125.00". */
  amount(): DecimalString {
    return minorToAmount(this.minor, CURRENCY_SCALE[this.currency]);
  }

  toCanonical(): { currency: C; amount: DecimalString } {
    return { amount: this.amount(), currency: this.currency };
  }

  /** For log lines only; canonicalJson refuses the instance and never calls toJSON. */
  toJSON(): { currency: C; amount: DecimalString } {
    return this.toCanonical();
  }

  [Symbol.toPrimitive](hint: string): string {
    return primitiveOrThrow(hint, 'Money', () => `${this.currency} ${this.amount()}`);
  }
}

export type AnyMoney = { [K in Currency]: Money<K> }[Currency];

export type FxField = '$' | 'as_of' | 'from' | 'rate' | 'source' | 'to' | (string & {});
export type FxReason = 'MISSING' | 'EXTRA' | 'INVALID';

export class FxRateError extends Error {
  readonly code = FX_RATE_INVALID;
  readonly field: FxField;
  readonly reason: FxReason;

  constructor(field: FxField, reason: FxReason) {
    super(`${FX_RATE_INVALID}: ${field} ${reason}`);
    this.name = 'FxRateError';
    this.field = field;
    this.reason = reason;
  }
}

const FX_KEYS = ['as_of', 'from', 'rate', 'source', 'to'] as const;

/** An explicit FX rate: 1 `from` = rate `to`, with its source and as-of instant. There is no implicit rate. */
export class FxRate<F extends Currency, T extends Currency> {
  readonly from: F;
  readonly to: T;
  readonly rate: Dec;
  readonly source: string;
  readonly asOf: Instant;
  declare readonly [invariant]: (f: F, t: T) => [F, T];
  readonly #brand = true;

  private constructor(from: F, to: T, rate: Dec, source: string, asOf: Instant) {
    this.from = from;
    this.to = to;
    this.rate = rate;
    this.source = source;
    this.asOf = asOf;
  }

  static isFxRate(value: unknown): value is AnyFxRate {
    return typeof value === 'object' && value !== null && #brand in value;
  }

  static of<F extends Currency, T extends Currency>(from: F, to: T, rate: Dec, source: string, asOf: Instant): FxRate<F, T> {
    if (!isCurrency(from)) throw new FxRateError('from', 'INVALID');
    if (!isCurrency(to)) throw new FxRateError('to', 'INVALID');
    if (!Dec.isDec(rate) || rate.sign() <= 0) throw new FxRateError('rate', 'INVALID');
    if (typeof source !== 'string' || source.length < 1 || source.length > 128) throw new FxRateError('source', 'INVALID');
    if (!Instant.isInstant(asOf)) throw new FxRateError('as_of', 'INVALID');
    if ((from as Currency) === (to as Currency)) throw new FxRateError('to', 'INVALID');
    return new FxRate(from, to, rate, source, asOf);
  }

  /**
   * {"as_of", "from", "rate", "source", "to"}. Every refusal is FX_RATE_INVALID with
   * .field and .reason, in this order: a missing key (key order), an extra key (sorted),
   * then as_of, from, to, rate, source, and last from ≠ to (on "to").
   */
  static parse(json: unknown): AnyFxRate {
    if (!isPlainObject(json)) throw new FxRateError('$', 'INVALID');
    for (const k of FX_KEYS) if (!Object.hasOwn(json, k)) throw new FxRateError(k, 'MISSING');
    const extra = Object.keys(json).filter((k) => !(FX_KEYS as readonly string[]).includes(k)).sort();
    if (extra[0] !== undefined) throw new FxRateError(extra[0], 'EXTRA');
    let asOf: Instant;
    try {
      asOf = Instant.parse(json.as_of);
    } catch {
      throw new FxRateError('as_of', 'INVALID');
    }
    if (!isCurrency(json.from)) throw new FxRateError('from', 'INVALID');
    if (!isCurrency(json.to)) throw new FxRateError('to', 'INVALID');
    let rate: Dec;
    try {
      rate = Dec.parse(json.rate);
    } catch {
      throw new FxRateError('rate', 'INVALID');
    }
    // Minimal form only, so a parse and write round trip is byte-exact.
    if (rate.sign() <= 0 || rate.toString() !== json.rate) throw new FxRateError('rate', 'INVALID');
    const source = json.source;
    if (typeof source !== 'string' || source.length < 1 || source.length > 128) throw new FxRateError('source', 'INVALID');
    if (json.from === json.to) throw new FxRateError('to', 'INVALID');
    return new FxRate(json.from, json.to, rate, source, asOf) as AnyFxRate;
  }

  toCanonical(): { from: F; to: T; rate: DecimalString; source: string; as_of: string } {
    return { as_of: this.asOf.toString(), from: this.from, rate: this.rate.toString(), source: this.source, to: this.to };
  }
}

export type AnyFxRate = { [F in Currency]: { [T in Currency]: FxRate<F, T> }[Currency] }[Currency];

/** m (in `from`) to `to`: round(minor × rate × 10^(scale_to − scale_from)) once, by `mode`. */
export function convert<F extends Currency, T extends Currency>(m: Money<F>, fx: FxRate<F, T>, mode: RoundingMode): Money<T> {
  assertSameCurrency(fx.from, m.currency);
  const k = fx.rate.fractionDigits();
  let n = m.minor * fx.rate.toUnscaled(k);
  let d = 10n ** BigInt(k);
  const shift = CURRENCY_SCALE[fx.to] - CURRENCY_SCALE[fx.from];
  if (shift >= 0) n *= 10n ** BigInt(shift);
  else d *= 10n ** BigInt(-shift);
  return Money.ofMinor(fx.to, roundQuotient(n, d, mode));
}

/** m (in `to`) back to `from`: round(minor ÷ rate × 10^(scale_from − scale_to)) once, by `mode`. */
export function convertBack<F extends Currency, T extends Currency>(m: Money<T>, fx: FxRate<F, T>, mode: RoundingMode): Money<F> {
  assertSameCurrency(fx.to, m.currency);
  const k = fx.rate.fractionDigits();
  let n = m.minor * 10n ** BigInt(k);
  let d = fx.rate.toUnscaled(k);
  const shift = CURRENCY_SCALE[fx.from] - CURRENCY_SCALE[fx.to];
  if (shift >= 0) n *= 10n ** BigInt(shift);
  else d *= 10n ** BigInt(-shift);
  return Money.ofMinor(fx.from, roundQuotient(n, d, mode));
}
