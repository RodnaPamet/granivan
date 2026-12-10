/**
 * The display formatter (Step 0b2; architecture §9.5). Every client renders money,
 * prices and quantities with these strings; evals/display/vectors.json pins them, and
 * packages/core, py/core (granivan_core.display) and later the Swift client all pass it.
 *
 * The readings of §9.5 behind each rule are in the 0b2 implementation note
 * (docs/implementation-notes/2026-12-10-money-and-contract-identity.md):
 * - ASCII digits, "," groups the integer part from 1,000, "." is the decimal point.
 * - Minus is U+2212 "−", plus is "+". Zero is never signed.
 * - money: "USD 125.00", the ISO code, a space, the number; a sign only when negative.
 * - pnl: signed when not zero; a loss on a table is also in parentheses: "USD (−125.00)".
 * - price: at the tick table's scale, rounded HALF_EVEN, never snapped to the tick; no
 *   currency; a negative price is refused. price_change: the same, signed by the
 *   rounded value. quantity: a signed integer.
 * - missing: "— " and the reason code, never 0.
 * - stale (the context has now and stale_after): "<formatted> · 4m 05s old" when the age
 *   is more than stale_after; an as_of more than 1 s after now is "— AS_OF_AFTER_NOW".
 * The formatter is pure: it never reads a clock; `now` is an input.
 */
import { CURRENCY_SCALE, isCurrency, type Currency } from './currency.ts';
import { Dec, type RoundingMode } from './decimal.ts';
import { Instant } from './instant.ts';
import { Money, type AnyMoney } from './money.ts';
import { Price, type AnyPrice } from './price.ts';
import { Quantity, type QuantityUnit } from './quantity.ts';
import { parseTickTableRef, type TickTable, type TickTableRegistry } from './tick-table.ts';

export const DISPLAY_INPUT_INVALID = 'DISPLAY_INPUT_INVALID';
/** The one rounding a display makes: a price with more digits than its table's scale. */
export const DISPLAY_PRICE_ROUNDING: RoundingMode = 'HALF_EVEN';

export const DISPLAY_KINDS = ['money', 'pnl', 'price', 'price_change', 'quantity'] as const;
export type DisplayKind = (typeof DISPLAY_KINDS)[number];
export const SURFACES = ['table', 'text'] as const;
export type Surface = (typeof SURFACES)[number];
/** ^[A-Z][A-Z_]{0,63}$: no digit, so a missing value never shows a figure (H10). */
export type ReasonCode = string;
export const REASON_CODE_RE = /^[A-Z][A-Z_]{0,63}$/;

const MINUS = '−';
const EM_DASH = '—';
const MIDDLE_DOT = '·';
/** §17's clock-skew bound. */
const SKEW_MICROS = 1_000_000n;

export class DisplayError extends Error {
  readonly code = DISPLAY_INPUT_INVALID;
  readonly reason: string;

  constructor(reason: string) {
    super(`${DISPLAY_INPUT_INVALID}: ${reason}`);
    this.name = 'DisplayError';
    this.reason = reason;
  }
}

export type DisplayValue<T> =
  | { readonly state: 'present'; readonly value: T; readonly asOf: Instant | null }
  | { readonly state: 'missing'; readonly reason: ReasonCode };

export interface DisplayContext {
  readonly surface: Surface;
  readonly now: Instant | null;
  readonly staleAfterMicros: bigint | null;
}

/** "1234567" → "1,234,567". */
function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** |value| at `scale` with the integer part grouped. The value already has at most `scale` digits. */
function magnitude(value: Dec, scale: number): string {
  const fixed = value.abs().toFixed(scale);
  const dot = fixed.indexOf('.');
  return dot < 0 ? group(fixed) : `${group(fixed.slice(0, dot))}${fixed.slice(dot)}`;
}

const signOf = (value: Dec): string => (value.sign() < 0 ? MINUS : value.sign() > 0 ? '+' : '');

function moneyDec(m: AnyMoney): Dec {
  return Dec.fromUnscaled(m.minor, CURRENCY_SCALE[m.currency]);
}

function checkContext(ctx: DisplayContext): void {
  if (!(SURFACES as readonly string[]).includes(ctx.surface)) throw new DisplayError('SURFACE');
  if ((ctx.now === null) !== (ctx.staleAfterMicros === null)) throw new DisplayError('STALE_CONTEXT_HALF');
  if (ctx.staleAfterMicros !== null && ctx.staleAfterMicros < 0n) throw new DisplayError('STALE_AFTER');
}

/** The age text: floored, the two largest units, the second zero-padded. */
function ageText(micros: bigint): string {
  const s = micros / 1_000_000n;
  const two = (n: bigint): string => n.toString().padStart(2, '0');
  if (s < 60n) return `${s}s`;
  if (s < 3600n) return `${s / 60n}m ${two(s % 60n)}s`;
  if (s < 86_400n) return `${s / 3600n}h ${two((s % 3600n) / 60n)}m`;
  return `${group((s / 86_400n).toString())}d ${two((s % 86_400n) / 3600n)}h`;
}

function render<T>(v: DisplayValue<T>, ctx: DisplayContext, body: (value: T) => string): string {
  checkContext(ctx);
  if (v.state === 'missing') {
    if (typeof v.reason !== 'string' || !REASON_CODE_RE.test(v.reason)) throw new DisplayError('REASON');
    return `${EM_DASH} ${v.reason}`;
  }
  if (v.state !== 'present') throw new DisplayError('STATE');
  if (v.asOf !== null && !Instant.isInstant(v.asOf)) throw new DisplayError('AS_OF');
  const text = body(v.value);
  if (ctx.now === null || ctx.staleAfterMicros === null) return text;
  if (v.asOf === null) throw new DisplayError('AS_OF_REQUIRED');
  let age = ctx.now.microsSince(v.asOf);
  if (age < -SKEW_MICROS) return `${EM_DASH} AS_OF_AFTER_NOW`;
  if (age < 0n) age = 0n;
  return age > ctx.staleAfterMicros ? `${text} ${MIDDLE_DOT} ${ageText(age)} old` : text;
}

export function formatMoney(v: DisplayValue<AnyMoney>, ctx: DisplayContext): string {
  return render(v, ctx, (m) => {
    if (!Money.isMoney(m)) throw new DisplayError('VALUE');
    const d = moneyDec(m);
    return `${m.currency} ${d.sign() < 0 ? MINUS : ''}${magnitude(d, CURRENCY_SCALE[m.currency])}`;
  });
}

export function formatPnl(v: DisplayValue<AnyMoney>, ctx: DisplayContext): string {
  return render(v, ctx, (m) => {
    if (!Money.isMoney(m)) throw new DisplayError('VALUE');
    const d = moneyDec(m);
    const signed = `${signOf(d)}${magnitude(d, CURRENCY_SCALE[m.currency])}`;
    return d.sign() < 0 && ctx.surface === 'table' ? `${m.currency} (${signed})` : `${m.currency} ${signed}`;
  });
}

function roundedPrice(p: AnyPrice, table: TickTable): Dec {
  if (!Price.isPrice(p)) throw new DisplayError('VALUE');
  return p.value.roundTo(table.scale, DISPLAY_PRICE_ROUNDING);
}

export function formatPrice(v: DisplayValue<AnyPrice>, table: TickTable, ctx: DisplayContext): string {
  return render(v, ctx, (p) => {
    // Refused before rounding: a price kind has no sign to lose.
    if (Price.isPrice(p) && p.sign() < 0) throw new DisplayError('NEGATIVE_PRICE');
    return magnitude(roundedPrice(p, table), table.scale);
  });
}

export function formatPriceChange(v: DisplayValue<AnyPrice>, table: TickTable, ctx: DisplayContext): string {
  return render(v, ctx, (p) => {
    const r = roundedPrice(p, table);
    return `${signOf(r)}${magnitude(r, table.scale)}`;
  });
}

export function formatQuantity<U extends QuantityUnit>(v: DisplayValue<Quantity<U>>, ctx: DisplayContext): string {
  return render(v, ctx, (q) => {
    if (!Quantity.isQuantity(q)) throw new DisplayError('VALUE');
    const sign = q.sign() < 0 ? MINUS : q.sign() > 0 ? '+' : '';
    return `${sign}${group((q.count < 0n ? -q.count : q.count).toString())}`;
  });
}

// ── The vector runner's entry ─────────────────────────────────────────────

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

function hasExactly(o: Record<string, unknown>, keys: readonly string[]): boolean {
  const have = Object.keys(o).sort();
  const want = [...keys].sort();
  return have.length === want.length && have.every((k, i) => k === want[i]);
}

function guard<T>(reason: string, read: () => T): T {
  try {
    return read();
  } catch (e) {
    if (e instanceof DisplayError) throw e;
    throw new DisplayError(reason);
  }
}

const STALE_AFTER_RE = /^(0|[1-9][0-9]{0,17})$/;

function readContext(json: unknown): DisplayContext {
  if (!isPlainObject(json) || !hasExactly(json, ['now', 'stale_after_s', 'surface'])) throw new DisplayError('CONTEXT');
  const surface = json.surface;
  if (surface !== 'table' && surface !== 'text') throw new DisplayError('SURFACE');
  const now = json.now === null ? null : guard('NOW', () => Instant.parse(json.now));
  let staleAfterMicros: bigint | null = null;
  if (json.stale_after_s !== null) {
    if (typeof json.stale_after_s !== 'string' || !STALE_AFTER_RE.test(json.stale_after_s)) throw new DisplayError('STALE_AFTER');
    staleAfterMicros = BigInt(json.stale_after_s) * 1_000_000n;
  }
  const ctx: DisplayContext = { surface: surface as Surface, now, staleAfterMicros };
  checkContext(ctx);
  return ctx;
}

function readValue<T>(json: unknown, inner: (v: unknown) => T): DisplayValue<T> {
  if (!isPlainObject(json)) throw new DisplayError('VALUE');
  if (json.state === 'missing') {
    if (!hasExactly(json, ['reason', 'state'])) throw new DisplayError('VALUE');
    if (typeof json.reason !== 'string' || !REASON_CODE_RE.test(json.reason)) throw new DisplayError('REASON');
    return { state: 'missing', reason: json.reason };
  }
  if (json.state !== 'present' || !hasExactly(json, ['as_of', 'state', 'value'])) throw new DisplayError('VALUE');
  const asOf = json.as_of === null ? null : guard('AS_OF', () => Instant.parse(json.as_of));
  return { state: 'present', value: guard('VALUE', () => inner(json.value)), asOf };
}

/** Parses one (value, instrument, kind, context) of evals/display/vectors.json and formats it. */
export function formatDisplayVector(input: unknown, tables: TickTableRegistry): string {
  if (!isPlainObject(input)) throw new DisplayError('VECTOR');
  const { value, instrument, kind, context } = input;
  if (typeof kind !== 'string' || !(DISPLAY_KINDS as readonly string[]).includes(kind)) throw new DisplayError('KIND');
  const ctx = readContext(context);
  if (kind === 'price' || kind === 'price_change') {
    if (!isPlainObject(instrument) || !hasExactly(instrument, ['currency', 'tick_table'])) throw new DisplayError('INSTRUMENT');
    const currency = instrument.currency;
    if (!isCurrency(currency)) throw new DisplayError('INSTRUMENT_CURRENCY');
    const table = guard('TICK_TABLE', () => tables.get(parseTickTableRef(instrument.tick_table)));
    const v = readValue(value, (j) => Price.parseAs(currency as Currency, j) as AnyPrice);
    return kind === 'price' ? formatPrice(v, table, ctx) : formatPriceChange(v, table, ctx);
  }
  if (instrument !== null) throw new DisplayError('INSTRUMENT');
  if (kind === 'quantity') {
    const v = readValue(value, (j) => Quantity.parse('CONTRACT', j));
    return formatQuantity(v, ctx);
  }
  const v = readValue(value, (j) => Money.parse(j));
  return kind === 'money' ? formatMoney(v, ctx) : formatPnl(v, ctx);
}
