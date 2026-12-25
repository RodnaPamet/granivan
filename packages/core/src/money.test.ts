// Money, Dec, Price, Quantity, ContractId and the tick tables beyond the shared vectors:
// properties over generated values (fast-check), the fixtures' settlement times (H4),
// the tick scale read from the table and nothing else (H5), canonical JSON refusing the
// instances, coercion refused at run time, and the package surface.
import * as fc from 'fast-check';
import tickTablesDoc from '../../../evals/money/tick-tables.json';
import { CANONICAL_VALUE_REFUSED, canonicalJson } from './canonical-json.ts';
import { ContractId, notional } from './contract-id.ts';
import { DECIMAL_PRECISION_EXCEEDED, DECIMAL_OUT_OF_RANGE, Dec, ROUNDING_MODES, VALUE_COERCION, roundQuotient } from './decimal.ts';
import { CalendarDate, Instant } from './instant.ts';
import { MONEY_MAX_MINOR, Money } from './money.ts';
import { Price } from './price.ts';
import { Quantity } from './quantity.ts';
import { TickTableRegistry, roundToTick, tickFor } from './tick-table.ts';
import { spxMonthly, testMult10, xsp } from './fixtures/contracts.ts';
import * as core from './index.ts';

const registry = TickTableRegistry.fromJson(tickTablesDoc);
const codeOf = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return (e as { code?: string }).code ?? 'NO_CODE';
  }
  return 'ACCEPTED';
};

const minor = fc.bigInt({ min: -(MONEY_MAX_MINOR / 4n), max: MONEY_MAX_MINOR / 4n });
/** Decimals in the domain: up to 34 significant digits, up to 20 fraction digits. */
const decimal = fc
  .tuple(fc.bigInt({ min: -(10n ** 30n), max: 10n ** 30n }), fc.integer({ min: 0, max: 20 }))
  .map(([u, s]) => Dec.fromUnscaled(u, s));

describe('Money properties on minor units', () => {
  test('plus is associative and commutative', async () => {
    await fc.assert(
      fc.property(minor, minor, minor, (a, b, c) => {
        const [x, y, z] = [a, b, c].map((m) => Money.ofMinor('USD', m)) as [Money<'USD'>, Money<'USD'>, Money<'USD'>];
        expect(x.plus(y).plus(z).equals(x.plus(y.plus(z)))).toBe(true);
        expect(x.plus(y).equals(y.plus(x))).toBe(true);
      }),
    );
  });

  test('parse(toCanonical(m)) is m, and the amount string round-trips with no loss', async () => {
    await fc.assert(
      fc.property(fc.bigInt({ min: -MONEY_MAX_MINOR, max: MONEY_MAX_MINOR }), fc.constantFrom('USD' as const, 'EUR' as const), (m, c) => {
        const money = Money.ofMinor(c, m);
        const back = Money.parseAs(c, money.toCanonical());
        expect(back.minor).toBe(m);
        expect(Money.parseAmount(c, money.amount()).minor).toBe(m);
      }),
    );
  });

  test('a USD and an EUR amount never mix at run time, whatever crossed an any boundary', () => {
    const usd = Money.ofMinor('USD', 1n);
    const eur = Money.ofMinor('EUR', 1n) as unknown as Money<'USD'>;
    for (const f of [() => usd.plus(eur), () => usd.minus(eur), () => usd.compare(eur), () => usd.equals(eur)]) {
      expect(codeOf(f)).toBe('CURRENCY_MISMATCH');
    }
  });
});

describe('Dec properties', () => {
  test('parse ∘ toString is the identity on domain values', async () => {
    await fc.assert(fc.property(decimal, (d) => expect(Dec.parse(d.toString()).equals(d)).toBe(true)));
  });

  test('plus is commutative, and associative where every step is exact', async () => {
    await fc.assert(
      fc.property(decimal, decimal, decimal, (a, b, c) => {
        let left: Dec;
        let right: Dec;
        try {
          left = a.plus(b).plus(c);
          right = a.plus(b.plus(c));
        } catch {
          return; // a step past 34 significant digits is refused, not rounded
        }
        expect(a.plus(b).equals(b.plus(a))).toBe(true);
        expect(left.equals(right)).toBe(true);
      }),
    );
  });

  test('every result is in the domain or refused with a named code; never rounded to 34 digits', async () => {
    const wide = fc
      .tuple(fc.bigInt({ min: -(10n ** 34n), max: 10n ** 34n }), fc.integer({ min: 0, max: 34 }))
      .map(([u, s]) => {
        try {
          return Dec.fromUnscaled(u, s);
        } catch {
          return Dec.ONE;
        }
      });
    await fc.assert(
      fc.property(wide, wide, fc.integer({ min: 0, max: 34 }), fc.constantFrom(...ROUNDING_MODES), (a, b, scale, mode) => {
        const ops = [() => a.plus(b), () => a.minus(b), () => a.times(b), () => a.roundTo(scale, mode), () => (b.isZero() ? a : a.dividedBy(b, scale, mode))];
        for (const op of ops) {
          let r: Dec;
          try {
            r = op();
          } catch (e) {
            expect([DECIMAL_PRECISION_EXCEEDED, DECIMAL_OUT_OF_RANGE]).toContain((e as { code: string }).code);
            continue;
          }
          expect(r.significantDigits()).toBeLessThanOrEqual(34);
          expect(r.fractionDigits()).toBeLessThanOrEqual(34);
          expect(r.abs().compare(Dec.parse('9999999999999999999999999999999999'))).toBeLessThanOrEqual(0);
        }
      }),
    );
  });

  test('roundQuotient agrees with a floor-based oracle for every mode', async () => {
    await fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }), fc.bigInt({ min: 1n, max: 10n ** 6n }), fc.boolean(), fc.constantFrom(...ROUNDING_MODES), (n, d0, neg, mode) => {
        const d = neg ? -d0 : d0;
        // The exact quotient as a fraction n/d with d > 0.
        const [N, D] = d < 0n ? [-n, -d] : [n, d];
        const floor = N >= 0n ? N / D : -((-N + D - 1n) / D);
        const rem = N - floor * D; // 0 <= rem < D
        const ceil = rem === 0n ? floor : floor + 1n;
        const toZero = N >= 0n ? floor : ceil;
        const away = N >= 0n ? ceil : floor;
        let want: bigint;
        if (rem === 0n) want = floor;
        else if (mode === 'FLOOR') want = floor;
        else if (mode === 'CEILING') want = ceil;
        else if (mode === 'DOWN') want = toZero;
        else if (mode === 'UP') want = away;
        else if (2n * rem < D) want = floor;
        else if (2n * rem > D) want = ceil;
        else want = mode === 'HALF_UP' ? away : mode === 'HALF_DOWN' ? toZero : floor % 2n === 0n ? floor : ceil;
        expect(roundQuotient(n, d, mode)).toBe(want);
      }),
    );
  });
});

describe('coercion is refused at run time', () => {
  const values: [string, unknown][] = [
    ['Dec', Dec.ONE],
    ['Money', Money.ofMinor('USD', 1n)],
    ['Price', Price.of('USD', Dec.ONE, 2)],
    ['Quantity', Quantity.contracts(1n)],
  ];
  test.each(values)('%s: Number(), unary +, arithmetic and < throw VALUE_COERCION; String() renders', (_, v) => {
    expect(codeOf(() => Number(v))).toBe(VALUE_COERCION);
    expect(codeOf(() => +(v as number))).toBe(VALUE_COERCION);
    expect(codeOf(() => (v as number) * 2)).toBe(VALUE_COERCION);
    expect(codeOf(() => (v as number) < 2)).toBe(VALUE_COERCION);
    expect(typeof String(v)).toBe('string');
  });
});

describe('canonical JSON refuses the instances; hashing goes through toCanonical()', () => {
  test.each<[string, unknown]>([
    ['Money', Money.ofMinor('USD', 1n)],
    ['Dec', Dec.ONE],
    ['Price', Price.of('USD', Dec.ONE, 2)],
    ['Instant', Instant.MIN],
    ['ContractId', xsp],
  ])('%s', (_, v) => {
    expect(codeOf(() => canonicalJson(v))).toBe(CANONICAL_VALUE_REFUSED);
  });

  test('toCanonical() of each is canonical JSON', () => {
    for (const v of [Money.ofMinor('USD', 1n).toCanonical(), Price.of('USD', Dec.ONE, 2).toCanonical(), xsp.toCanonical()]) {
      expect(codeOf(() => canonicalJson(v))).toBe('ACCEPTED');
    }
  });
});

describe('contract fixtures', () => {
  test('XSP (PM) and SPX monthly (AM) differ in settlement time (H4; MK-1, MK-2)', () => {
    expect(xsp.settlementTime).toBe('PM');
    expect(spxMonthly.settlementTime).toBe('AM');
    expect(xsp.settlementTime).not.toBe(spxMonthly.settlementTime);
  });

  test('XSP 1 contract at 1.25 is USD 125.00, and the multiplier comes from the contract (H2)', () => {
    const p = Price.parseAs('USD', { currency: 'USD', price: '1.25' });
    expect(notional(xsp, Quantity.contracts(1n), p).toCanonical()).toEqual({ amount: '125.00', currency: 'USD' });
    expect(notional(testMult10, Quantity.contracts(1n), p).toCanonical()).toEqual({ amount: '12.50', currency: 'USD' });
  });

  test('a multiplier that is not a whole number of dollars is used to the cent (Step 0H-review)', () => {
    // An adjusted contract's deliverable can carry cents: minor units, never major units.
    const adjusted = ContractId.parseAs('USD', { ...xsp.toCanonical(), multiplier: { amount: '10.25', currency: 'USD' } });
    const p = Price.parseAs('USD', { currency: 'USD', price: '1.20' });
    expect(notional(adjusted, Quantity.contracts(1n), p).toCanonical()).toEqual({ amount: '12.30', currency: 'USD' });
  });

  test('a ContractId without a multiplier or a settlement time is refused at parse (H3, H4)', () => {
    for (const key of ['multiplier', 'settlement_time', 'style', 'settlement']) {
      const json = Object.fromEntries(Object.entries(xsp.toCanonical()).filter(([k]) => k !== key));
      let error: { code?: string; field?: string; reason?: string } = {};
      try {
        ContractId.parse(json);
      } catch (e) {
        error = e as typeof error;
      }
      expect([error.code, error.field, error.reason]).toEqual(['CONTRACT_ID_INVALID', key, 'MISSING']);
    }
  });

  test('toOccSymbol is the one direction: a symbol from a contract', () => {
    const s = xsp.toOccSymbol();
    expect([s.root, s.expiry.toString(), s.right, s.strike.toString()]).toEqual(['XSP', '2026-12-18', 'CALL', '600']);
    expect('multiplier' in s).toBe(false);
  });
});

describe('the tick comes from the dated table and from nothing else (H5)', () => {
  const testTick = registry.get({ name: 'test-tick-0005', effectiveFrom: CalendarDate.parse('2026-12-09') });

  test('the XSP fixture reads its 0.01 from test-xsp', () => {
    const table = registry.get(xsp.tickTable);
    const p = Price.parseAs('USD', { currency: 'USD', price: '1.2549' });
    expect(tickFor(table, p, 'SIMPLE').toString()).toBe('0.01');
    expect(roundToTick(table, p, 'SIMPLE', 'HALF_EVEN').text()).toBe('1.25');
  });

  test('the same contract repointed at an injected 0.005 table rounds to 0.005 at scale 3', () => {
    const repointed = ContractId.parseAs('USD', {
      ...xsp.toCanonical(),
      tick_table: { effective_from: '2026-12-09', name: 'test-tick-0005' },
    });
    const table = registry.get(repointed.tickTable);
    expect(table).toBe(testTick);
    const p = Price.parseAs('USD', { currency: 'USD', price: '1.2549' });
    expect(tickFor(table, p, 'SIMPLE').toString()).toBe('0.005');
    expect(roundToTick(table, p, 'SIMPLE', 'HALF_EVEN').text()).toBe('1.255');
  });
});

describe('instants', () => {
  test('epoch microseconds round-trip through the canonical string', async () => {
    await fc.assert(
      fc.property(fc.bigInt({ min: Instant.MIN.epochMicros, max: Instant.MAX.epochMicros }), (us) => {
        const i = Instant.fromEpochMicros(us);
        expect(Instant.parse(i.toString()).epochMicros).toBe(us);
        expect(i.toString()).toHaveLength(27);
      }),
    );
  });

  test('the canonical string agrees with Date where Date is exact (whole milliseconds, years 1970..9999)', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 253402300799999 }), (ms) => {
        const iso = new Date(ms).toISOString(); // a conversion of a given instant (allowed), as the oracle
        expect(Instant.fromEpochMillis(ms).toString()).toBe(`${iso.slice(0, 23)}000Z`);
      }),
    );
  });
});

test('the package exports the Step 0b2 surface', () => {
  for (const name of ['Dec', 'Money', 'Price', 'Quantity', 'ContractId', 'notional', 'Instant', 'CalendarDate', 'FixedClock', 'SteppingClock', 'systemClock', 'parseOccSymbolFrom', 'formatOccSymbol', 'formatDisplayVector', 'TickTableRegistry']) {
    expect(typeof (core as Record<string, unknown>)[name]).not.toBe('undefined');
  }
  // Only the source-taking OCC parser is exported (MK-28 decides the form).
  expect('parseOccSymbol' in core).toBe(false);
});
