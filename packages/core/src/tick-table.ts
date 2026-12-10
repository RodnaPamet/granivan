/**
 * Dated tick tables and their references (Step 0b2, G1; facts MK-1, MK-2, MK-7). Its
 * Python twin is granivan_core.tick_table.
 *
 * A contract names a dated table ({"effective_from": "2026-11-16", "name": "test-xsp"}),
 * never a tick: XSP's 0.01 at all prices holds only while SPY stays in the Penny
 * Interval Program, reviewed quarterly. The registry resolves a reference exactly; it
 * never picks the latest table or falls back to a constant. The real tables are built in
 * Step 2d; evals/money/tick-tables.json holds the test tables, all named "test-…".
 *
 * Each order type has contiguous tiers [from, below): the first from 0, the last with
 * below null, every increment positive with at most `scale` fraction digits, and every
 * boundary a multiple of both adjacent increments, so rounding across a boundary stays on
 * tick. A tier is chosen by |price|; rounding works on the signed count of increments.
 */
import type { Currency } from './currency.ts';
import { DECIMAL_MAX_SCALE, Dec, roundQuotient, type RoundingMode } from './decimal.ts';
import { CalendarDate } from './instant.ts';
import { Price } from './price.ts';
import { canonicalJson } from './canonical-json.ts';

export const TICK_TABLE_INVALID = 'TICK_TABLE_INVALID';
export const TICK_TABLE_UNKNOWN = 'TICK_TABLE_UNKNOWN';
export const TICK_TABLE_CONFLICT = 'TICK_TABLE_CONFLICT';
export const PRICE_OFF_TICK = 'PRICE_OFF_TICK';

export const ORDER_TYPES = ['SIMPLE', 'COMPLEX'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export type TickTableErrorCode = typeof TICK_TABLE_INVALID | typeof TICK_TABLE_UNKNOWN | typeof TICK_TABLE_CONFLICT | typeof PRICE_OFF_TICK;

export class TickTableError extends Error {
  readonly code: TickTableErrorCode;

  constructor(code: TickTableErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'TickTableError';
    this.code = code;
  }
}

export interface TickTableRef {
  readonly name: string;
  readonly effectiveFrom: CalendarDate;
}

/** [from, below); below is null on the last tier. */
export interface TickTier {
  readonly from: Dec;
  readonly below: Dec | null;
  readonly increment: Dec;
}

export interface TickTable {
  readonly name: string;
  readonly effectiveFrom: CalendarDate;
  readonly scale: number;
  readonly source: { readonly fact: string; readonly readOn: CalendarDate };
  readonly tiers: { readonly [K in OrderType]: readonly TickTier[] };
}

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SCALE_RE = /^(0|[1-9][0-9]?)$/;
const JSON_ORDER_TYPE: { readonly [K in OrderType]: string } = { SIMPLE: 'simple', COMPLEX: 'complex' };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

const invalid = (detail: string): TickTableError => new TickTableError(TICK_TABLE_INVALID, detail);

function exactKeys(o: Record<string, unknown>, keys: readonly string[], where: string): void {
  const have = Object.keys(o).sort();
  const want = [...keys].sort();
  if (have.length !== want.length || have.some((k, i) => k !== want[i])) throw invalid(`${where} has keys ${have.join(', ')}; want ${want.join(', ')}`);
}

function readDate(v: unknown, where: string): CalendarDate {
  try {
    return CalendarDate.parse(v);
  } catch {
    throw invalid(`${where} is not a calendar date`);
  }
}

function readDec(v: unknown, where: string): Dec {
  try {
    return Dec.parse(v);
  } catch {
    throw invalid(`${where} is not a decimal`);
  }
}

/** Is a an integer multiple of b (b > 0)? */
function isMultiple(a: Dec, b: Dec): boolean {
  const k = Math.max(a.fractionDigits(), b.fractionDigits());
  return a.toUnscaled(k) % b.toUnscaled(k) === 0n;
}

export function parseTickTableRef(json: unknown): TickTableRef {
  if (!isPlainObject(json)) throw invalid('a tick table reference is an object');
  exactKeys(json, ['effective_from', 'name'], 'a tick table reference');
  if (typeof json.name !== 'string' || !NAME_RE.test(json.name)) throw invalid(`${JSON.stringify(json.name)} is not a tick table name`);
  return { name: json.name, effectiveFrom: readDate(json.effective_from, 'effective_from') };
}

export function tickTableRefToCanonical(ref: TickTableRef): { name: string; effective_from: string } {
  return { effective_from: ref.effectiveFrom.toString(), name: ref.name };
}

function parseTiers(v: unknown, scale: number, where: string): TickTier[] {
  if (!Array.isArray(v) || v.length === 0) throw invalid(`${where} is not a non-empty list of tiers`);
  const tiers: TickTier[] = [];
  for (const [i, raw] of v.entries()) {
    if (!isPlainObject(raw)) throw invalid(`${where}[${i}] is not an object`);
    exactKeys(raw, ['below', 'from', 'increment'], `${where}[${i}]`);
    const from = readDec(raw.from, `${where}[${i}].from`);
    const below = raw.below === null ? null : readDec(raw.below, `${where}[${i}].below`);
    const increment = readDec(raw.increment, `${where}[${i}].increment`);
    if (increment.sign() <= 0 || increment.fractionDigits() > scale) throw invalid(`${where}[${i}] increment ${increment} is not positive at scale ${scale}`);
    const previous = tiers.at(-1);
    if (previous === undefined ? !from.isZero() : previous.below === null || !previous.below.equals(from)) {
      throw invalid(`${where}[${i}] does not start where the tier before it ends`);
    }
    if (below !== null && below.compare(from) <= 0) throw invalid(`${where}[${i}] is empty`);
    if (previous !== undefined && (!isMultiple(from, previous.increment) || !isMultiple(from, increment))) {
      throw invalid(`${where}[${i}] boundary ${from} is not a multiple of both increments`);
    }
    tiers.push({ from, below, increment });
  }
  if (tiers.at(-1)?.below !== null) throw invalid(`${where}: the last tier has an upper bound`);
  return tiers;
}

function parseTable(json: unknown): TickTable {
  if (!isPlainObject(json)) throw invalid('a tick table is an object');
  exactKeys(json, ['effective_from', 'name', 'scale', 'source', 'tiers'], 'a tick table');
  const ref = parseTickTableRef({ effective_from: json.effective_from, name: json.name });
  if (typeof json.scale !== 'string' || !SCALE_RE.test(json.scale) || Number(json.scale) > DECIMAL_MAX_SCALE) throw invalid(`${ref.name}: scale`);
  const scale = Number(json.scale);
  const source = json.source;
  if (!isPlainObject(source)) throw invalid(`${ref.name}: source`);
  exactKeys(source, ['fact', 'read_on'], `${ref.name}: source`);
  if (typeof source.fact !== 'string' || source.fact.length === 0) throw invalid(`${ref.name}: source.fact`);
  const readOn = readDate(source.read_on, `${ref.name}: source.read_on`);
  const tiersJson = json.tiers;
  if (!isPlainObject(tiersJson)) throw invalid(`${ref.name}: tiers`);
  exactKeys(tiersJson, ['complex', 'simple'], `${ref.name}: tiers`);
  return {
    name: ref.name,
    effectiveFrom: ref.effectiveFrom,
    scale,
    source: { fact: source.fact, readOn },
    tiers: {
      SIMPLE: parseTiers(tiersJson.simple, scale, `${ref.name}: simple`),
      COMPLEX: parseTiers(tiersJson.complex, scale, `${ref.name}: complex`),
    },
  };
}

const refKey = (ref: TickTableRef): string => `${ref.name}@${ref.effectiveFrom.toString()}`;

export class TickTableRegistry {
  readonly #tables: ReadonlyMap<string, TickTable>;

  private constructor(tables: ReadonlyMap<string, TickTable>) {
    this.#tables = tables;
  }

  /** The shape of evals/money/tick-tables.json: {"format": "granivan.tick-tables/1", "tables": [...]}. */
  static fromJson(doc: unknown): TickTableRegistry {
    if (!isPlainObject(doc) || doc.format !== 'granivan.tick-tables/1' || !Array.isArray(doc.tables)) {
      throw invalid('a tick table document is {"format": "granivan.tick-tables/1", "tables": [...]}');
    }
    return TickTableRegistry.fromTables(doc.tables);
  }

  /** Two tables with one reference and different content are TICK_TABLE_CONFLICT; an identical repeat is one table. */
  static fromTables(tables: readonly unknown[]): TickTableRegistry {
    const byRef = new Map<string, TickTable>();
    const bytes = new Map<string, string>();
    for (const json of tables) {
      const table = parseTable(json);
      const key = refKey(table);
      const canonical = Array.from(canonicalJson(json), (b) => b.toString(16).padStart(2, '0')).join('');
      const seen = bytes.get(key);
      if (seen !== undefined && seen !== canonical) throw new TickTableError(TICK_TABLE_CONFLICT, `${key} is defined twice with different content`);
      bytes.set(key, canonical);
      byRef.set(key, table);
    }
    return new TickTableRegistry(byRef);
  }

  /** The table the reference names exactly; TICK_TABLE_UNKNOWN otherwise. */
  get(ref: TickTableRef): TickTable {
    const table = this.#tables.get(refKey(ref));
    if (table === undefined) throw new TickTableError(TICK_TABLE_UNKNOWN, `no tick table ${refKey(ref)}`);
    return table;
  }

  refs(): readonly TickTableRef[] {
    return [...this.#tables.values()].map((t) => ({ name: t.name, effectiveFrom: t.effectiveFrom }));
  }
}

/** The increment that applies to |price|. */
export function tickFor<C extends Currency>(table: TickTable, price: Price<C>, orderType: OrderType): Dec {
  const tiers = table.tiers[orderType];
  if (tiers === undefined) throw invalid(`${String(orderType)} is not an order type`);
  const magnitude = price.value.abs();
  for (const tier of tiers) {
    if (tier.below === null || magnitude.compare(tier.below) < 0) return tier.increment;
  }
  throw invalid(`${table.name}: no tier holds ${price.value}`);
}

export function isOnTick<C extends Currency>(table: TickTable, price: Price<C>, orderType: OrderType): boolean {
  return isMultiple(price.value, tickFor(table, price, orderType));
}

export function assertOnTick<C extends Currency>(table: TickTable, price: Price<C>, orderType: OrderType): void {
  if (!isOnTick(table, price, orderType)) throw new TickTableError(PRICE_OFF_TICK, `${price.value} is not on the ${table.name} tick`);
}

/**
 * The price rounded to a whole number of increments by `mode`, at the table's scale. The
 * tier is chosen by |price|; the signed count is rounded as Dec.roundTo rounds a signed
 * value (CEILING toward +∞, UP away from zero). HALF_EVEN means an even count.
 */
export function roundToTick<C extends Currency>(table: TickTable, price: Price<C>, orderType: OrderType, mode: RoundingMode): Price<C> {
  const increment = tickFor(table, price, orderType);
  const k = Math.max(price.value.fractionDigits(), increment.fractionDigits());
  const count = roundQuotient(price.value.toUnscaled(k), increment.toUnscaled(k), mode);
  const value = Dec.fromUnscaled(count * increment.toUnscaled(table.scale), table.scale);
  return Price.of(price.currency, value, table.scale);
}
