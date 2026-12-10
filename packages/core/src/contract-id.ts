/**
 * ContractId and notional (Step 0b2, G2; facts MK-1, MK-2, MK-3). Its Python twin is
 * granivan_core.contract_id.
 *
 * Every field is required at parse and in ContractId.of, and none has a default: not the
 * multiplier, the style, the settlement or the settlement time (SPX monthlies are
 * AM-settled, XSP and SPXW PM-settled). A refusal is CONTRACT_ID_INVALID with .field and
 * .reason, one per object, in a fixed order so both languages name the same field: a
 * non-object ($), the first missing key in key order, the first extra key in sorted
 * order, then each field's validity in key order. A nested failure (a bad multiplier
 * Money, a bad strike Price) is INVALID on the outer field.
 *
 * notional(contract, quantity, price) is the only way from a price to money: the
 * multiplier is part of the type, so quantity × price without it does not compile. It is
 * computed in integers and never rounds: an inexact product is NOTIONAL_INEXACT, checked
 * before the range. A ContractId is never built from an OCC symbol: the multiplier comes
 * from the broker's contract details (Alpaca's own docs say its `size` must not be used
 * as one). The lesson is clearfills' policy.py, whose notional ignored the 100×
 * multiplier; no code is copied.
 */
import { CURRENCY_MISMATCH, CurrencyError, type Currency } from './currency.ts';
import { CalendarDate } from './instant.ts';
import { Money, type AnyMoney } from './money.ts';
import { RIGHTS, formatOccSymbol, type OccSymbol, type Right } from './occ-symbol.ts';
import { Price, type AnyPrice } from './price.ts';
import { QUANTITY_UNIT_MISMATCH, Quantity, QuantityError } from './quantity.ts';
import { parseTickTableRef, tickTableRefToCanonical, type TickTableRef } from './tick-table.ts';
import type { DecimalString } from './decimal-string.ts';

export const CONTRACT_ID_INVALID = 'CONTRACT_ID_INVALID';
export const NOTIONAL_INEXACT = 'NOTIONAL_INEXACT';

export const STYLES = ['EUROPEAN', 'AMERICAN'] as const;
export type Style = (typeof STYLES)[number];
export const SETTLEMENTS = ['CASH', 'PHYSICAL'] as const;
export type Settlement = (typeof SETTLEMENTS)[number];
export const SETTLEMENT_TIMES = ['AM', 'PM'] as const;
export type SettlementTime = (typeof SETTLEMENT_TIMES)[number];

/** The strike's scale: OSI strikes are "expressed decimally down to 3 places" (MK-27). */
export const STRIKE_SCALE = 3;

export const CONTRACT_ID_KEYS = [
  'broker_ids',
  'expiry',
  'multiplier',
  'right',
  'root',
  'settlement',
  'settlement_time',
  'strike',
  'style',
  'tick_table',
  'underlying',
] as const;
export type ContractIdKey = (typeof CONTRACT_ID_KEYS)[number];
export type ContractIdReason = 'MISSING' | 'EXTRA' | 'INVALID';

export class ContractIdError extends Error {
  readonly code = CONTRACT_ID_INVALID;
  readonly field: string;
  readonly reason: ContractIdReason;

  constructor(field: string, reason: ContractIdReason) {
    super(`${CONTRACT_ID_INVALID}: ${field} ${reason}`);
    this.name = 'ContractIdError';
    this.field = field;
    this.reason = reason;
  }
}

export class NotionalError extends Error {
  readonly code = NOTIONAL_INEXACT;

  constructor(detail: string) {
    super(`${NOTIONAL_INEXACT}: ${detail}`);
    this.name = 'NotionalError';
  }
}

export interface ContractIdFields<C extends Currency> {
  /** ^[A-Z0-9][A-Z0-9.]{0,15}$, e.g. "SPX". */
  readonly underlying: string;
  /** The OSI root, ^[A-Z0-9]{1,6}$: "SPXW" and "SPXO" sit under the underlying "SPX". */
  readonly root: string;
  /** The America/New_York calendar date of expiration. */
  readonly expiry: CalendarDate;
  /** At scale 3, > 0, in the multiplier's currency. */
  readonly strike: Price<C>;
  readonly right: Right;
  /** Money per point, > 0. Required: there is no default. */
  readonly multiplier: Money<C>;
  readonly style: Style;
  readonly settlement: Settlement;
  readonly settlementTime: SettlementTime;
  readonly tickTable: TickTableRef;
  /** Broker name to that broker's id; may be empty. */
  readonly brokerIds: Readonly<Record<string, string>>;
}

export interface ContractIdJson {
  broker_ids: Record<string, string>;
  expiry: string;
  multiplier: { amount: DecimalString; currency: Currency };
  right: Right;
  root: string;
  settlement: Settlement;
  settlement_time: SettlementTime;
  strike: { currency: Currency; price: DecimalString };
  style: Style;
  tick_table: { name: string; effective_from: string };
  underlying: string;
}

const UNDERLYING_RE = /^[A-Z0-9][A-Z0-9.]{0,15}$/;
const ROOT_RE = /^[A-Z0-9]{1,6}$/;
const BROKER_NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;
const BROKER_ID_RE = /^[\x21-\x7e]{1,64}$/;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

const oneOf = <T extends string>(set: readonly T[], v: unknown): v is T => typeof v === 'string' && (set as readonly string[]).includes(v);

function attempt<T>(field: ContractIdKey, read: () => T): T {
  try {
    return read();
  } catch {
    throw new ContractIdError(field, 'INVALID');
  }
}

function readBrokerIds(v: unknown): Record<string, string> {
  if (!isPlainObject(v)) throw new ContractIdError('broker_ids', 'INVALID');
  const out: Record<string, string> = {};
  for (const [name, id] of Object.entries(v)) {
    if (!BROKER_NAME_RE.test(name) || typeof id !== 'string' || !BROKER_ID_RE.test(id)) throw new ContractIdError('broker_ids', 'INVALID');
    out[name] = id;
  }
  return out;
}

/** Validates every field of a ContractId; the same checks for of() and parse(). */
function validated<C extends Currency>(f: ContractIdFields<C>): ContractIdFields<C> {
  const brokerIds = readBrokerIds(isPlainObject(f.brokerIds) ? { ...f.brokerIds } : f.brokerIds);
  if (!CalendarDate.isCalendarDate(f.expiry)) throw new ContractIdError('expiry', 'INVALID');
  if (!Money.isMoney(f.multiplier) || f.multiplier.sign() <= 0) throw new ContractIdError('multiplier', 'INVALID');
  if (!oneOf(RIGHTS, f.right)) throw new ContractIdError('right', 'INVALID');
  if (typeof f.root !== 'string' || !ROOT_RE.test(f.root)) throw new ContractIdError('root', 'INVALID');
  if (!oneOf(SETTLEMENTS, f.settlement)) throw new ContractIdError('settlement', 'INVALID');
  if (!oneOf(SETTLEMENT_TIMES, f.settlementTime)) throw new ContractIdError('settlement_time', 'INVALID');
  const strike = f.strike;
  if (!Price.isPrice(strike) || strike.currency !== f.multiplier.currency || strike.scale !== STRIKE_SCALE || strike.sign() <= 0) {
    throw new ContractIdError('strike', 'INVALID');
  }
  if (!oneOf(STYLES, f.style)) throw new ContractIdError('style', 'INVALID');
  const tickTable = attempt('tick_table', () => parseTickTableRef(tickTableRefToCanonical(f.tickTable)));
  if (typeof f.underlying !== 'string' || !UNDERLYING_RE.test(f.underlying)) throw new ContractIdError('underlying', 'INVALID');
  return { ...f, brokerIds: Object.freeze(brokerIds), tickTable };
}

export class ContractId<C extends Currency> implements ContractIdFields<C> {
  readonly underlying: string;
  readonly root: string;
  readonly expiry: CalendarDate;
  readonly strike: Price<C>;
  readonly right: Right;
  readonly multiplier: Money<C>;
  readonly style: Style;
  readonly settlement: Settlement;
  readonly settlementTime: SettlementTime;
  readonly tickTable: TickTableRef;
  readonly brokerIds: Readonly<Record<string, string>>;
  // An object literal with every field is still not a ContractId (H2).
  readonly #brand = true;

  private constructor(f: ContractIdFields<C>) {
    this.underlying = f.underlying;
    this.root = f.root;
    this.expiry = f.expiry;
    this.strike = f.strike;
    this.right = f.right;
    this.multiplier = f.multiplier;
    this.style = f.style;
    this.settlement = f.settlement;
    this.settlementTime = f.settlementTime;
    this.tickTable = f.tickTable;
    this.brokerIds = f.brokerIds;
  }

  static isContractId(value: unknown): value is AnyContractId {
    return typeof value === 'object' && value !== null && #brand in value;
  }

  /** Validates every field; no defaults. */
  static of<C extends Currency>(fields: ContractIdFields<C>): ContractId<C> {
    if (!isPlainObject(fields)) throw new ContractIdError('$', 'INVALID');
    return new ContractId(validated(fields));
  }

  /** The canonical JSON shape; see the module header for the refusal order. */
  static parse(json: unknown): AnyContractId {
    if (!isPlainObject(json)) throw new ContractIdError('$', 'INVALID');
    for (const k of CONTRACT_ID_KEYS) if (!Object.hasOwn(json, k)) throw new ContractIdError(k, 'MISSING');
    const extra = Object.keys(json).filter((k) => !(CONTRACT_ID_KEYS as readonly string[]).includes(k)).sort();
    if (extra[0] !== undefined) throw new ContractIdError(extra[0], 'EXTRA');
    const brokerIds = readBrokerIds(json.broker_ids);
    const expiry = attempt('expiry', () => CalendarDate.parse(json.expiry));
    const multiplier: AnyMoney = attempt('multiplier', () => Money.parse(json.multiplier));
    if (multiplier.sign() <= 0) throw new ContractIdError('multiplier', 'INVALID');
    if (!oneOf(RIGHTS, json.right)) throw new ContractIdError('right', 'INVALID');
    if (typeof json.root !== 'string' || !ROOT_RE.test(json.root)) throw new ContractIdError('root', 'INVALID');
    if (!oneOf(SETTLEMENTS, json.settlement)) throw new ContractIdError('settlement', 'INVALID');
    if (!oneOf(SETTLEMENT_TIMES, json.settlement_time)) throw new ContractIdError('settlement_time', 'INVALID');
    const strike: AnyPrice = attempt('strike', () => Price.parse(json.strike));
    if (strike.currency !== multiplier.currency || strike.scale !== STRIKE_SCALE || strike.sign() <= 0) {
      throw new ContractIdError('strike', 'INVALID');
    }
    if (!oneOf(STYLES, json.style)) throw new ContractIdError('style', 'INVALID');
    const tickTable = attempt('tick_table', () => parseTickTableRef(json.tick_table));
    if (typeof json.underlying !== 'string' || !UNDERLYING_RE.test(json.underlying)) throw new ContractIdError('underlying', 'INVALID');
    const fields = {
      brokerIds,
      expiry,
      multiplier,
      right: json.right,
      root: json.root,
      settlement: json.settlement,
      settlementTime: json.settlement_time,
      strike,
      style: json.style,
      tickTable,
      underlying: json.underlying,
    } as ContractIdFields<Currency>;
    // validated() repeats every check, in the same key order, for of() as well.
    return new ContractId(validated(fields)) as AnyContractId;
  }

  static parseAs<C extends Currency>(currency: C, json: unknown): ContractId<C> {
    const c = ContractId.parse(json);
    if (c.currency !== currency) throw new CurrencyError(CURRENCY_MISMATCH, `${c.currency} against ${currency}`);
    return c as unknown as ContractId<C>;
  }

  /** The multiplier's currency, which is the strike's. */
  get currency(): C {
    return this.multiplier.currency;
  }

  toCanonical(): ContractIdJson {
    const brokerIds: Record<string, string> = {};
    for (const k of Object.keys(this.brokerIds).sort()) brokerIds[k] = this.brokerIds[k] as string;
    return {
      broker_ids: brokerIds,
      expiry: this.expiry.toString(),
      multiplier: { amount: this.multiplier.amount(), currency: this.multiplier.currency },
      right: this.right,
      root: this.root,
      settlement: this.settlement,
      settlement_time: this.settlementTime,
      strike: { currency: this.strike.currency, price: this.strike.text() },
      style: this.style,
      tick_table: tickTableRefToCanonical(this.tickTable),
      underlying: this.underlying,
    };
  }

  /** The one direction allowed: a symbol from a contract, never a contract from a symbol. */
  toOccSymbol(): OccSymbol {
    const symbol: OccSymbol = { root: this.root, expiry: this.expiry, right: this.right, strike: this.strike.value };
    formatOccSymbol(symbol, 'PADDED');
    return symbol;
  }
}

export type AnyContractId = { [K in Currency]: ContractId<K> }[Currency];

/**
 * price × multiplier × quantity, exactly, in integers: with price = c × 10^−k,
 * n = c × multiplier.minor × count and the result is n / 10^k minor units. An inexact
 * result is NOTIONAL_INEXACT (checked first), never rounded; then the Money range.
 */
export function notional<C extends Currency>(contract: ContractId<C>, quantity: Quantity<'CONTRACT'>, price: Price<C>): Money<C> {
  if (quantity.unit !== 'CONTRACT') throw new QuantityError(QUANTITY_UNIT_MISMATCH, `a notional takes contracts, not ${quantity.unit}`);
  if (price.currency !== contract.currency) throw new CurrencyError(CURRENCY_MISMATCH, `${price.currency} against ${contract.currency}`);
  const k = price.value.fractionDigits();
  const n = price.value.toUnscaled(k) * contract.multiplier.minor * quantity.count;
  const d = 10n ** BigInt(k);
  if (n % d !== 0n) throw new NotionalError(`${price.text()} × ${contract.multiplier.amount()} × ${quantity.count} is not a whole minor unit`);
  return Money.ofMinor(contract.currency, n / d);
}
