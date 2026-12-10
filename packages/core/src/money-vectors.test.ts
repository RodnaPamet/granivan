// Runs every vector of evals/money/vectors.json through packages/core. Its twin is
// py/core/tests/test_money_vectors.py: both read the one file, so TypeScript and Python
// round, refuse and spell every value the same way (H7). A vector carries exactly one of
// `expected` or `refused`; a refusal may also name the error's .field and .reason.
import doc from '../../../evals/money/vectors.json';
import tickTablesDoc from '../../../evals/money/tick-tables.json';
import { CalendarDate, Instant } from './instant.ts';
import { Dec, isRoundingMode, type RoundingMode } from './decimal.ts';
import { FxRate, Money, convert, convertBack, type AnyFxRate, type AnyMoney } from './money.ts';
import { Price, type AnyPrice } from './price.ts';
import { Quantity, type QuantityUnit } from './quantity.ts';
import { TickTableRegistry, assertOnTick, isOnTick, parseTickTableRef, roundToTick, tickFor, type OrderType } from './tick-table.ts';
import { ContractId, notional } from './contract-id.ts';
import { formatOccSymbol, parseOccSymbolFrom, type OccSymbolForm, type OccSymbolSource } from './occ-symbol.ts';
import * as fixtures from './fixtures/contracts.ts';

type Vector = Record<string, unknown> & { name: string };
type Outcome = { expected: unknown } | { refused: string; refused_field?: string; refused_reason?: string };

const registry = TickTableRegistry.fromJson(tickTablesDoc);

/** Runs `f`; a thrown error with a .code becomes a refusal carrying its .field and .reason. */
function run(f: () => unknown): Outcome {
  try {
    return { expected: f() };
  } catch (e) {
    const err = e as { code?: unknown; field?: unknown; reason?: unknown };
    if (typeof err.code !== 'string') throw e;
    const out: Outcome = { refused: err.code };
    if (typeof err.field === 'string') out.refused_field = err.field;
    if (typeof err.reason === 'string') out.refused_reason = err.reason;
    return out;
  }
}

/** What the vector says, in the same shape as run(): refused_field and refused_reason only when the vector names them. */
function wanted(v: Vector): Outcome {
  if ('refused' in v) {
    const out: Outcome = { refused: v.refused as string };
    if (v.refused_field !== undefined) out.refused_field = v.refused_field as string;
    if (v.refused_reason !== undefined) out.refused_reason = v.refused_reason as string;
    return out;
  }
  return { expected: v.expected };
}

/** Compares, keeping .field and .reason only when the vector names them. */
function check(v: Vector, f: () => unknown): void {
  const want = wanted(v);
  const got = run(f);
  if ('refused' in got && 'refused' in want) {
    if (want.refused_field === undefined) delete got.refused_field;
    if (want.refused_reason === undefined) delete got.refused_reason;
  }
  expect(got).toEqual(want);
}

const s = (x: unknown): string => x as string;
const scaleOf = (x: unknown): number => Number(s(x));
const modeOf = (x: unknown): RoundingMode => {
  if (!isRoundingMode(x)) throw new Error(`bad mode ${String(x)}`);
  return x;
};
const moneyOut = (m: AnyMoney) => ({ ...m.toCanonical(), minor: m.minor.toString() });
const priceOut = (p: AnyPrice) => ({ ...p.toCanonical(), scale: String(p.scale) });
const moneyIn = (x: unknown): AnyMoney => Money.parse(x);
// Typed as USD to reach the generic lookups; the run-time currency checks still apply.
const priceIn = (x: unknown): Price<'USD'> => Price.parse(x) as Price<'USD'>;
const quantityIn = (x: unknown) => {
  const q = x as { unit: QuantityUnit; count: string };
  return Quantity.parse(q.unit, q.count);
};
const symbolOut = (o: { root: string; expiry: CalendarDate; right: string; strike: Dec }) => ({
  expiry: o.expiry.toString(),
  right: o.right,
  root: o.root,
  strike: o.strike.toString(),
});
const cases = (list: readonly unknown[]): [string, Vector][] => (list as Vector[]).map((v) => [v.name, v]);
// The JSON import is typed by its contents; the runner reads it as data.
const d = doc as unknown as Record<string, Record<string, unknown[]> | unknown[]>;
const section = (a: string, b?: string): [string, Vector][] => {
  const top = d[a];
  return cases((b === undefined ? top : (top as Record<string, unknown[]>)[b]) as unknown[]);
};

test('the file is the format the runner reads, with no JSON number anywhere', () => {
  expect(doc.format).toBe('granivan.money-vectors/1');
  expect(doc.tick_tables).toBe('evals/money/tick-tables.json');
  const numbers: string[] = [];
  const walk = (x: unknown, path: string): void => {
    if (typeof x === 'number') numbers.push(path);
    else if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${path}[${i}]`));
    else if (typeof x === 'object' && x !== null) for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`);
  };
  walk(doc, '$');
  expect(numbers).toEqual([]);
});

describe('decimal', () => {
  test.each(section('decimal', 'parse'))('%s', (_, v) => {
    const input = 'input_json' in v ? JSON.parse(s(v.input_json)) : v.input;
    check(v, () => Dec.parse(input).toString());
  });
  test.each(section('decimal', 'to_fixed'))('%s', (_, v) => check(v, () => Dec.parse(v.input).toFixed(scaleOf(v.scale))));
  test.each(section('decimal', 'exact'))('%s', (_, v) =>
    check(v, () => {
      const a = Dec.parse(v.a);
      if (v.op === 'negated') return a.negated().toString();
      const b = Dec.parse(v.b);
      return (v.op === 'plus' ? a.plus(b) : v.op === 'minus' ? a.minus(b) : a.times(b)).toString();
    }),
  );
  test.each(section('decimal', 'round'))('%s', (_, v) =>
    check(v, () => {
      const scale = scaleOf(v.scale);
      return Dec.parse(v.value).roundTo(scale, modeOf(v.mode)).toFixed(scale);
    }),
  );
  test.each(section('decimal', 'arith_round'))('%s', (_, v) =>
    check(v, () => {
      const a = Dec.parse(v.a);
      const b = Dec.parse(v.b);
      const exact = v.op === 'plus' ? a.plus(b) : v.op === 'minus' ? a.minus(b) : a.times(b);
      expect(exact.toString()).toBe(v.exact);
      const scale = scaleOf(v.scale);
      return exact.roundTo(scale, modeOf(v.mode)).toFixed(scale);
    }),
  );
  test.each(section('decimal', 'divide'))('%s', (_, v) =>
    check(v, () => {
      const scale = scaleOf(v.scale);
      return Dec.parse(v.dividend).dividedBy(Dec.parse(v.divisor), scale, modeOf(v.mode)).toFixed(scale);
    }),
  );
});

describe('money', () => {
  test.each(section('money', 'parse'))('%s', (_, v) => check(v, () => moneyOut(Money.parse(JSON.parse(s(v.input))))));
  test.each(section('money', 'ops'))('%s', (_, v) =>
    check(v, () => {
      // AnyMoney reaches the run-time currency check, as JSON input would.
      const a = moneyIn(v.a) as Money<'USD'>;
      switch (v.op) {
        case 'plus':
          return moneyOut(a.plus(moneyIn(v.b) as Money<'USD'>));
        case 'minus':
          return moneyOut(a.minus(moneyIn(v.b) as Money<'USD'>));
        case 'compare':
          return String(a.compare(moneyIn(v.b) as Money<'USD'>));
        case 'equals':
          return a.equals(moneyIn(v.b) as Money<'USD'>);
        case 'negated':
          return moneyOut(a.negated());
        case 'times_integer':
          return moneyOut(a.timesInteger(BigInt(s(v.b))));
        default:
          throw new Error(`unknown op ${String(v.op)}`);
      }
    }),
  );
  test.each(section('money', 'scaled_by'))('%s', (_, v) =>
    check(v, () => moneyOut(moneyIn(v.money).scaledBy(Dec.parse(v.factor), modeOf(v.mode)))),
  );
});

describe('fx', () => {
  test.each(section('fx', 'parse'))('%s', (_, v) => check(v, () => FxRate.parse(v.input).toCanonical()));
  test.each(section('fx', 'convert'))('%s', (_, v) =>
    check(v, () => {
      const fx = FxRate.parse(v.fx) as FxRate<'EUR', 'USD'>;
      const m = moneyIn(v.money);
      return moneyOut(v.op === 'convert' ? convert(m as Money<'EUR'>, fx, modeOf(v.mode)) : convertBack(m as Money<'USD'>, fx, modeOf(v.mode)));
    }),
  );
  test('an FX rate built with FxRate.of round-trips through parse', () => {
    const fx: AnyFxRate = FxRate.of('EUR', 'USD', Dec.parse('1.0842'), 'test-fixture', Instant.parse('2026-12-09T16:00:00.000000Z'));
    expect(FxRate.parse(fx.toCanonical()).toCanonical()).toEqual(fx.toCanonical());
  });
});

describe('price and quantity', () => {
  test.each(section('price', 'parse'))('%s', (_, v) => check(v, () => priceOut(Price.parse(JSON.parse(s(v.input))))));
  test.each(section('price', 'ops'))('%s', (_, v) =>
    check(v, () => {
      const a = priceIn(v.a) as Price<'USD'>;
      const b = priceIn(v.b) as Price<'USD'>;
      if (v.op === 'compare') return String(a.compare(b));
      return priceOut(v.op === 'plus' ? a.plus(b) : a.minus(b));
    }),
  );
  test.each(section('quantity', 'parse'))('%s', (_, v) => check(v, () => Quantity.parse(v.unit as QuantityUnit, v.input).toCanonical()));
  test.each(section('quantity', 'ops'))('%s', (_, v) =>
    check(v, () => {
      const a = quantityIn(v.a) as Quantity<'CONTRACT'>;
      switch (v.op) {
        case 'plus':
          return a.plus(quantityIn(v.b) as Quantity<'CONTRACT'>).toCanonical();
        case 'minus':
          return a.minus(quantityIn(v.b) as Quantity<'CONTRACT'>).toCanonical();
        case 'negated':
          return a.negated().toCanonical();
        case 'times_ratio':
          return a.timesRatio(BigInt(s(v.b))).toCanonical();
        default:
          throw new Error(`unknown op ${String(v.op)}`);
      }
    }),
  );
});

describe('tick tables', () => {
  const table = (v: Vector) => registry.get(parseTickTableRef(v.table));
  test.each(section('tick', 'tick_for'))('%s', (_, v) =>
    check(v, () => {
      const t = table(v);
      return tickFor(t, priceIn(v.price), v.order_type as OrderType).toFixed(t.scale);
    }),
  );
  test.each(section('tick', 'on_tick'))('%s', (_, v) => check(v, () => isOnTick(table(v), priceIn(v.price), v.order_type as OrderType)));
  test.each(section('tick', 'assert_on_tick'))('%s', (_, v) =>
    check(v, () => assertOnTick(table(v), priceIn(v.price), v.order_type as OrderType)),
  );
  test.each(section('tick', 'round_to_tick'))('%s', (_, v) =>
    check(v, () => roundToTick(table(v), priceIn(v.price), v.order_type as OrderType, modeOf(v.mode)).toCanonical()),
  );
  test.each(section('tick', 'resolve'))('%s', (_, v) => check(v, () => table(v)));
  test.each(section('tick', 'load'))('%s', (_, v) =>
    check(v, () => {
      TickTableRegistry.fromTables('tables' in v ? (v.tables as unknown[]) : [v.table]);
      return true;
    }),
  );
});

describe('contract ids and notional', () => {
  test.each(section('contract_id', 'fixtures'))('%s', (_, v) => {
    const f = fixtures[v.fixture as keyof typeof fixtures];
    expect(f.toCanonical()).toEqual(v.canonical);
  });
  test.each(section('contract_id', 'parse'))('%s', (_, v) => check(v, () => ContractId.parse(v.input).toCanonical()));
  test.each(section('notional'))('%s', (_, v) =>
    check(v, () => {
      const c = fixtures[v.contract as keyof typeof fixtures];
      return moneyOut(notional(c, quantityIn(v.quantity) as Quantity<'CONTRACT'>, priceIn(v.price) as Price<'USD'>));
    }),
  );
});

describe('OCC symbols', () => {
  test.each(section('occ', 'parse'))('%s', (_, v) =>
    check(v, () => {
      const source = v.source as OccSymbolSource;
      const symbol = parseOccSymbolFrom(source, v.input);
      // Every accepted symbol also round-trips through the formatter in its source's form.
      const form: OccSymbolForm = source === 'alpaca' ? 'COMPACT' : 'PADDED';
      expect(formatOccSymbol(symbol, form)).toBe(v.input);
      return symbolOut(symbol);
    }),
  );
  test.each(section('occ', 'format'))('%s', (_, v) =>
    check(v, () => {
      const sym = v.symbol as { root: string; expiry: string; right: 'CALL' | 'PUT'; strike: string };
      return formatOccSymbol(
        { root: sym.root, expiry: CalendarDate.parse(sym.expiry), right: sym.right, strike: Dec.parse(sym.strike) },
        v.form as OccSymbolForm,
      );
    }),
  );
});

describe('instants and calendar dates', () => {
  test.each(section('instant', 'parse'))('%s', (_, v) =>
    check(v, () =>
      (v.mode === 'STRICT' ? Instant.parse(v.input) : Instant.parseRfc3339(s(v.input), v.mode as 'REFUSE' | 'TRUNCATE')).toString(),
    ),
  );
  test.each(section('calendar_date', 'parse'))('%s', (_, v) =>
    check(v, () => {
      const date = CalendarDate.parse(v.input);
      return ('plus_days' in v ? date.plusDays(Number(s(v.plus_days))) : date).toString();
    }),
  );
});
