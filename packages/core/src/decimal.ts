/**
 * Dec: the one decimal type of packages/core (Step 0b2, G1). It wraps decimal.js 10.6.0,
 * and this file is the only one allowed to import that library (local/single-import-seam).
 * Its Python twin is granivan_core.decimals; both run the shared vectors in
 * evals/money/vectors.json and evals/money/generated-vectors.json.
 *
 * The domain, the same in both languages: a finite decimal with at most 34 significant
 * digits, at most 34 fraction digits in its minimal form, and |v| < 10^34. Every result
 * is exact inside the domain or refused with a named code; nothing is rounded except by
 * roundTo and dividedBy, which take a scale and a mode, both required (no default mode,
 * no implicit rounding).
 *
 * decimal.js defaults to precision 20 and HALF_UP, its constructor accepts exponents and
 * a leading "+", its toFixed() rounds implicitly and its div rounds to precision first.
 * So: parse checks the 0b grammar before the library sees a string; arithmetic runs in a
 * private clone at precision 128, which holds every exact in-domain sum and product, so
 * it never rounds; rounding is toDP from the exact value; division is one integer
 * algorithm, written the same in Python (roundQuotient below).
 */
import Decimal from 'decimal.js';
import { DECIMAL_STRING_INVALID, DECIMAL_STRING_RE, type DecimalString } from './decimal-string.ts';

export const DECIMAL_PRECISION_EXCEEDED = 'DECIMAL_PRECISION_EXCEEDED';
export const DECIMAL_OUT_OF_RANGE = 'DECIMAL_OUT_OF_RANGE';
export const DECIMAL_DIVISION_BY_ZERO = 'DECIMAL_DIVISION_BY_ZERO';
export const DECIMAL_SCALE_EXCEEDED = 'DECIMAL_SCALE_EXCEEDED';
export const DECIMAL_SCALE_INVALID = 'DECIMAL_SCALE_INVALID';
export const VALUE_COERCION = 'VALUE_COERCION';

export type DecimalErrorCode =
  | typeof DECIMAL_STRING_INVALID
  | typeof DECIMAL_PRECISION_EXCEEDED
  | typeof DECIMAL_OUT_OF_RANGE
  | typeof DECIMAL_DIVISION_BY_ZERO
  | typeof DECIMAL_SCALE_EXCEEDED
  | typeof DECIMAL_SCALE_INVALID;

export class DecimalError extends Error {
  readonly code: DecimalErrorCode;

  constructor(code: DecimalErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'DecimalError';
    this.code = code;
  }
}

/** Thrown when a value class is coerced to a number (`+x`, `Number(x)`, `x * 2`, `x < y`). */
export class ValueCoercionError extends Error {
  readonly code = VALUE_COERCION;

  constructor(what: string) {
    super(`${VALUE_COERCION}: a ${what} is not a number; use its methods`);
    this.name = 'ValueCoercionError';
  }
}

/** The Symbol.toPrimitive of every value class: the string hint renders, any other throws. */
export function primitiveOrThrow(hint: string, what: string, render: () => string): string {
  if (hint === 'string') return render();
  throw new ValueCoercionError(what);
}

export const ROUNDING_MODES = ['HALF_EVEN', 'HALF_UP', 'HALF_DOWN', 'UP', 'DOWN', 'CEILING', 'FLOOR'] as const;
export type RoundingMode = (typeof ROUNDING_MODES)[number];

export const DECIMAL_PRECISION = 34;
export const DECIMAL_MAX_SCALE = 34;
export const DECIMAL_MAX_INPUT_LENGTH = 72;

/** decimal.js rounding constants by name (decimal.d.ts). UP and DOWN are away from and toward zero. */
const RM: { readonly [K in RoundingMode]: Decimal.Rounding } = {
  HALF_EVEN: 6,
  HALF_UP: 4,
  HALF_DOWN: 5,
  UP: 0,
  DOWN: 1,
  CEILING: 2,
  FLOOR: 3,
};

// A private clone: precision 128 exceeds every exact result of in-domain operands
// (sums <= 69 digits, products <= 68), so arithmetic never rounds. Its rounding mode
// is never relied on. Exponents are never printed.
const Exact = Decimal.clone({ precision: 128, rounding: 6, toExpNeg: -9e15, toExpPos: 9e15 });
type DecimalJs = InstanceType<typeof Exact>;

const LIMIT = new Exact('1e34');

export function isRoundingMode(value: unknown): value is RoundingMode {
  return typeof value === 'string' && (ROUNDING_MODES as readonly string[]).includes(value);
}

/** A scale argument must be an integer in 0..34; checked before anything else. */
export function assertScale(scale: unknown): number {
  if (typeof scale !== 'number' || !Number.isInteger(scale) || scale < 0 || scale > DECIMAL_MAX_SCALE) {
    throw new DecimalError(DECIMAL_SCALE_INVALID, `${String(scale)} is not a scale in 0..${DECIMAL_MAX_SCALE}`);
  }
  return scale;
}

function assertMode(mode: unknown): RoundingMode {
  if (!isRoundingMode(mode)) throw new TypeError(`${String(mode)} is not a rounding mode`);
  return mode;
}

/** |x| for a bigint. */
const absBig = (x: bigint): bigint => (x < 0n ? -x : x);

/**
 * n ÷ d rounded once to an integer by `mode`. The one rounding primitive for division,
 * money scaling and FX, identical in py/core (decimals.round_quotient). Truncation is
 * toward zero; the mode then uses the sign, 2|r| against |d|, and the parity of q.
 */
export function roundQuotient(n: bigint, d: bigint, mode: RoundingMode): bigint {
  assertMode(mode);
  if (d === 0n) throw new DecimalError(DECIMAL_DIVISION_BY_ZERO, 'division by zero');
  const negative = n < 0n !== d < 0n;
  const an = absBig(n);
  const ad = absBig(d);
  const q = an / ad;
  const r = an % ad;
  let up = false;
  if (r !== 0n) {
    const twice = 2n * r;
    switch (mode) {
      case 'UP':
        up = true;
        break;
      case 'DOWN':
        up = false;
        break;
      case 'CEILING':
        up = !negative;
        break;
      case 'FLOOR':
        up = negative;
        break;
      case 'HALF_UP':
        up = twice >= ad;
        break;
      case 'HALF_DOWN':
        up = twice > ad;
        break;
      case 'HALF_EVEN':
        up = twice > ad || (twice === ad && q % 2n === 1n);
        break;
    }
  }
  const magnitude = up ? q + 1n : q;
  return negative ? -magnitude : magnitude;
}

/** A finite decimal in the domain above. Immutable; built only by its static methods. */
export class Dec {
  readonly #v: DecimalJs;

  private constructor(value: DecimalJs) {
    this.#v = value;
  }

  static isDec(value: unknown): value is Dec {
    return typeof value === 'object' && value !== null && #v in value;
  }

  /** Every result passes here: unsigned zero, then precision, then range. */
  private static checked(x: DecimalJs, what: () => string): Dec {
    if (x.isZero()) return Dec.ZERO;
    if (x.sd() > DECIMAL_PRECISION) {
      throw new DecimalError(DECIMAL_PRECISION_EXCEEDED, `${what()} needs more than ${DECIMAL_PRECISION} significant digits`);
    }
    if (x.abs().gte(LIMIT) || x.decimalPlaces() > DECIMAL_MAX_SCALE) {
      throw new DecimalError(DECIMAL_OUT_OF_RANGE, `${what()} is outside the decimal domain`);
    }
    return new Dec(x);
  }

  static readonly ZERO: Dec = new Dec(new Exact(0));
  static readonly ONE: Dec = new Dec(new Exact(1));

  /**
   * Reads a decimal string. In order: at most 72 UTF-16 code units (DECIMAL_OUT_OF_RANGE),
   * the 0b grammar (DECIMAL_STRING_INVALID), at most 34 significant digits
   * (DECIMAL_PRECISION_EXCEEDED), the range (DECIMAL_OUT_OF_RANGE). Never rounds.
   */
  static parse(text: unknown): Dec {
    if (typeof text !== 'string') throw new DecimalError(DECIMAL_STRING_INVALID, `${typeof text} is not a decimal string`);
    if (text.length > DECIMAL_MAX_INPUT_LENGTH) {
      throw new DecimalError(DECIMAL_OUT_OF_RANGE, `a decimal string of ${text.length} code units is longer than ${DECIMAL_MAX_INPUT_LENGTH}`);
    }
    if (!DECIMAL_STRING_RE.test(text)) throw new DecimalError(DECIMAL_STRING_INVALID, `${JSON.stringify(text)} is not a decimal string`);
    return Dec.checked(new Exact(text), () => JSON.stringify(text));
  }

  static fromInteger(n: bigint): Dec {
    return Dec.checked(new Exact(n.toString()), () => n.toString());
  }

  /** unscaled × 10^−scale, exactly. */
  static fromUnscaled(unscaled: bigint, scale: number): Dec {
    assertScale(scale);
    return Dec.checked(new Exact(unscaled.toString()).times(new Exact(10).pow(-scale)), () => `${unscaled}e-${scale}`);
  }

  plus(o: Dec): Dec {
    return Dec.checked(this.#v.plus(o.#v), () => `${this} + ${o}`);
  }

  minus(o: Dec): Dec {
    return Dec.checked(this.#v.minus(o.#v), () => `${this} - ${o}`);
  }

  times(o: Dec): Dec {
    return Dec.checked(this.#v.times(o.#v), () => `${this} × ${o}`);
  }

  negated(): Dec {
    return Dec.checked(this.#v.negated(), () => `-(${this})`);
  }

  abs(): Dec {
    return Dec.checked(this.#v.abs(), () => `|${this}|`);
  }

  /**
   * this ÷ divisor at `scale` fraction digits, rounded once from the exact quotient by
   * `mode`. Not decimal.js div, which rounds to its precision first (double rounding).
   */
  dividedBy(divisor: Dec, scale: number, mode: RoundingMode): Dec {
    assertScale(scale);
    assertMode(mode);
    if (divisor.isZero()) throw new DecimalError(DECIMAL_DIVISION_BY_ZERO, `${this} ÷ 0`);
    const [ca, ea] = this.unscaledParts();
    const [cb, eb] = divisor.unscaledParts();
    // this / divisor × 10^scale = ca × 10^(eb − ea + scale) / cb
    const shift = eb - ea + scale;
    const n = shift >= 0 ? ca * 10n ** BigInt(shift) : ca;
    const d = shift >= 0 ? cb : cb * 10n ** BigInt(-shift);
    return Dec.fromUnscaledChecked(roundQuotient(n, d, mode), scale, () => `${this} ÷ ${divisor}`);
  }

  private static fromUnscaledChecked(unscaled: bigint, scale: number, what: () => string): Dec {
    return Dec.checked(new Exact(unscaled.toString()).times(new Exact(10).pow(-scale)), what);
  }

  /** Rounds once to `scale` fraction digits by `mode`; the value itself when it already fits. */
  roundTo(scale: number, mode: RoundingMode): Dec {
    assertScale(scale);
    assertMode(mode);
    if (this.fractionDigits() <= scale) return this;
    return Dec.checked(this.#v.toDecimalPlaces(scale, RM[mode]), () => `${this} rounded to ${scale}`);
  }

  compare(o: Dec): -1 | 0 | 1 {
    const c = this.#v.comparedTo(o.#v);
    return c < 0 ? -1 : c > 0 ? 1 : 0;
  }

  equals(o: Dec): boolean {
    return this.#v.eq(o.#v);
  }

  sign(): -1 | 0 | 1 {
    return this.#v.isZero() ? 0 : this.#v.isNeg() ? -1 : 1;
  }

  isZero(): boolean {
    return this.#v.isZero();
  }

  isInteger(): boolean {
    return this.#v.isInteger();
  }

  /** Fraction digits of the minimal form (1.50 has 1). */
  fractionDigits(): number {
    return this.#v.decimalPlaces();
  }

  /** From the first to the last non-zero digit; 1 for zero. */
  significantDigits(): number {
    return this.#v.sd();
  }

  /** [coefficient, fraction digits] of the minimal form: 1.5 is [15n, 1]. */
  private unscaledParts(): [bigint, number] {
    const dp = this.fractionDigits();
    return [BigInt(this.#v.toFixed(dp).replace('.', '')), dp];
  }

  /** this × 10^scale as an integer, exactly; DECIMAL_SCALE_EXCEEDED if it is not one. */
  toUnscaled(scale: number): bigint {
    assertScale(scale);
    const [c, dp] = this.unscaledParts();
    if (dp > scale) throw new DecimalError(DECIMAL_SCALE_EXCEEDED, `${this} has more than ${scale} fraction digits`);
    return c * 10n ** BigInt(scale - dp);
  }

  /** Padded with zeros to `scale` fraction digits. Never rounds: DECIMAL_SCALE_EXCEEDED instead. */
  toFixed(scale: number): DecimalString {
    assertScale(scale);
    if (this.fractionDigits() > scale) throw new DecimalError(DECIMAL_SCALE_EXCEEDED, `${this} has more than ${scale} fraction digits`);
    return this.#v.toFixed(scale) as DecimalString;
  }

  /** The minimal form: no exponent, no trailing fraction zeros, "0" never "-0". */
  toString(): DecimalString {
    return this.#v.toFixed() as DecimalString;
  }

  toJSON(): DecimalString {
    return this.toString();
  }

  [Symbol.toPrimitive](hint: string): string {
    return primitiveOrThrow(hint, 'Dec', () => this.toString());
  }
}
