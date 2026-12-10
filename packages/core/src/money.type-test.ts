// Type tests for Step 0b2 (H1, H2, H3, H6). `npm run typecheck` compiles this file; Jest
// does not run it (it is not *.test.ts). Each @ts-expect-error marks a line that must NOT
// compile: if the line ever compiles, the directive is unused and tsc fails (TS2578). The
// positive controls beside them must compile, so a broken import cannot make every line
// fail for the wrong reason.
import { ContractId, notional, type ContractIdFields } from './contract-id.ts';
import { Dec } from './decimal.ts';
import { CalendarDate } from './instant.ts';
import { Money } from './money.ts';
import { parseOccSymbolFrom } from './occ-symbol.ts';
import { Price } from './price.ts';
import { Quantity } from './quantity.ts';
import { roundToTick, type TickTable } from './tick-table.ts';
import { xsp } from './fixtures/contracts.ts';

declare const table: TickTable;
const usd = Money.ofMinor('USD', 100n);
const usd2 = Money.ofMinor('USD', 200n);
const eur = Money.ofMinor('EUR', 100n);
const one = Quantity.contracts(1n);
const p = Price.of('USD', Dec.parse('1.25'), 2);
const pEur = Price.of('EUR', Dec.parse('1.25'), 2);

// ── H1: Money<USD> and Money<EUR> do not mix ────────────────────────────
export const sum: Money<'USD'> = usd.plus(usd2); // positive control
// @ts-expect-error -- adding EUR to USD must not compile (H1)
usd.plus(eur);
// @ts-expect-error -- subtracting EUR from USD must not compile (H1)
usd.minus(eur);
// @ts-expect-error -- comparing USD with EUR must not compile (H1)
usd.compare(eur);
// @ts-expect-error -- widening Money<USD> to Money<Currency> must not compile: it would let EUR in
export const widened: Money<'USD' | 'EUR'> = usd;
// @ts-expect-error -- an object literal is never Money: the class is nominal (#brand)
export const fakeMoney: Money<'USD'> = { currency: 'USD', minor: 100n };

// ── H2: no notional without the multiplier ──────────────────────────────
export const n: Money<'USD'> = notional(xsp, one, p); // positive control
/** Number arithmetic: what `quantity * price` would need its operands to be. */
declare function times(a: number, b: number): number;
// @ts-expect-error -- a quantity times a price without the multiplier must not compile (G2)
times(one, p);
// @ts-expect-error -- Quantity has no times(Price): notional() is the only way to money (G2)
one.times(p);
// @ts-expect-error -- shares are not contracts: notional takes Quantity<'CONTRACT'>
notional(xsp, Quantity.shares(1n), p);
// @ts-expect-error -- an EUR price against a USD contract must not compile
notional(xsp, one, pEur);
// @ts-expect-error -- a per-share price's text is not an amount of money
Money.parseAmount('USD', p.text());
export const amount = Money.parseAmount('USD', '125.00'); // positive control: plain text is fine
const literal = {
  underlying: 'XSP', root: 'XSP', expiry: CalendarDate.parse('2026-12-18'), strike: Price.of('USD', Dec.parse('600'), 3), right: 'CALL',
  multiplier: usd, style: 'EUROPEAN', settlement: 'CASH', settlementTime: 'PM', tickTable: xsp.tickTable, brokerIds: {},
} as const;
// @ts-expect-error -- an object literal with every field is still not a ContractId (#brand)
notional(literal, one, p);
// @ts-expect-error -- an object literal is never a Price (#brand)
export const fakePrice: Price<'USD'> = { currency: 'USD', value: Dec.ONE, scale: 2 };

// ── H3: no ContractId without a multiplier ──────────────────────────────
export const built = ContractId.of(literal); // positive control
declare const withoutMultiplier: Omit<typeof literal, 'multiplier'>;
// @ts-expect-error -- the multiplier is required; there is no default (H3)
ContractId.of(withoutMultiplier);
declare const withoutSettlementTime: Omit<typeof literal, 'settlementTime'>;
// @ts-expect-error -- the settlement time is required; there is no default (H4)
ContractId.of(withoutSettlementTime);

// ── H6: no ContractId from an OCC symbol alone ──────────────────────────
const symbol = parseOccSymbolFrom('cboe', 'XSP   271217P00555000');
// @ts-expect-error -- a symbol lacks the multiplier, style, settlement and more (H6)
ContractId.of(symbol);
// @ts-expect-error -- nor does it pass as the fields with the symbol's own names
export const fromSymbol: ContractIdFields<'USD'> = symbol;

// ── Every rounding names its mode (P1) ──────────────────────────────────
// @ts-expect-error -- roundTo without a mode must not compile: no implicit rounding
Dec.ONE.roundTo(2);
// @ts-expect-error -- dividedBy without a mode must not compile
Dec.ONE.dividedBy(Dec.ONE, 2);
// @ts-expect-error -- roundToTick without a mode must not compile
roundToTick(table, p, 'SIMPLE');
export const rounded = Dec.ONE.roundTo(2, 'HALF_EVEN'); // positive control
