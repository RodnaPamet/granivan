// The Validator's own arithmetic (Step 1d item 2; G1, G2, G14, G15): the worked example, a
// sign check, a known worst case, defined risk, and OD-14 (a)'s requirement.
import { Dec, Money, Price, Quantity, ContractId } from '@granivan/core';
import { xsp, testMult10 } from '../../../packages/core/src/fixtures/contracts.ts';
import { combinationMaxLoss, limitOf, payoffMaxLoss, requiredBuyingPower, uncoveredShort, type ArithmeticLeg } from '../src/arithmetic.ts';

const px = (t: string) => Price.parseAs('USD', { currency: 'USD', price: t });
const at = (c: ContractId<'USD'>, strike: string, right: 'PUT' | 'CALL' = 'PUT'): ContractId<'USD'> =>
  ContractId.parseAs('USD', { ...c.toCanonical(), strike: { currency: 'USD', price: strike }, right });
const one = Quantity.contracts(1n);
const vertical = (c: ContractId<'USD'>, short: string, long: string): ArithmeticLeg[] => [
  { contract: at(c, short), side: 'SELL', ratio: 1 },
  { contract: at(c, long), side: 'BUY', ratio: 1 },
];
const loss = (r: ReturnType<typeof combinationMaxLoss>) => (r.kind === 'BOUNDED' ? r.maxLoss.amount() : r.kind);

test('the worked example: width 1.00, credit 0.10, multiplier 100, quantity 1 is USD 90.00', () => {
  expect(loss(combinationMaxLoss(vertical(xsp, '500.000', '499.000'), one, px('0.10')))).toBe('90.00');
});

test('the multiplier comes from the contract: multiplier 10 gives 9.00, never a fixed 100', () => {
  expect(loss(combinationMaxLoss(vertical(testMult10, '500.000', '499.000'), one, px('0.10')))).toBe('9.00');
});

test('sign check: more credit, less loss; a debit adds to it; quantity scales it', () => {
  const legs = vertical(xsp, '500.000', '495.000');
  expect(loss(combinationMaxLoss(legs, one, px('1.00')))).toBe('400.00');
  expect(loss(combinationMaxLoss(legs, one, px('1.50')))).toBe('350.00');
  expect(loss(combinationMaxLoss(legs, one, px('-0.50')))).toBe('550.00');
  expect(loss(combinationMaxLoss(legs, Quantity.contracts(3n), px('1.00')))).toBe('1200.00');
});

test('known worst case: a long put spread (debit) loses exactly its debit', () => {
  const legs: ArithmeticLeg[] = [
    { contract: at(xsp, '500.000'), side: 'BUY', ratio: 1 },
    { contract: at(xsp, '495.000'), side: 'SELL', ratio: 1 },
  ];
  expect(loss(combinationMaxLoss(legs, one, px('-2.00')))).toBe('200.00');
});

test('an iron condor loses the wider wing less the credit', () => {
  const legs: ArithmeticLeg[] = [
    { contract: at(xsp, '490.000'), side: 'SELL', ratio: 1 },
    { contract: at(xsp, '485.000'), side: 'BUY', ratio: 1 },
    { contract: at(xsp, '510.000', 'CALL'), side: 'SELL', ratio: 1 },
    { contract: at(xsp, '520.000', 'CALL'), side: 'BUY', ratio: 1 },
  ];
  expect(loss(combinationMaxLoss(legs, one, px('1.20')))).toBe('880.00');
});

test('an uncovered short call is unbounded; an uncovered short is named', () => {
  const legs: ArithmeticLeg[] = [{ contract: at(xsp, '510.000', 'CALL'), side: 'SELL', ratio: 1 }];
  expect(loss(combinationMaxLoss(legs, one, px('1.00')))).toBe('UNBOUNDED');
  expect(uncoveredShort(legs)).toMatch(/CALL/);
  expect(uncoveredShort(vertical(xsp, '500.000', '495.000'))).toBeNull();
});

test('held positions with their premium: the 590/585 vertical at 2.15/1.40 marks 425.00', () => {
  const positions = [
    { contract: at(xsp, '590.000'), count: -1n },
    { contract: at(xsp, '585.000'), count: 1n },
  ];
  const r = payoffMaxLoss(positions, Money.parseAmount('USD', '75.00'));
  expect(r.kind === 'BOUNDED' ? r.maxLoss.amount() : null).toBe('425.00');
});

test('OD-14 (a): (width × multiplier) × 1.02 − credit, rounded up to the cent', () => {
  const r = requiredBuyingPower(vertical(xsp, '575.000', '570.000'), one, px('0.15'), Dec.parse('1.02'));
  expect(r.kind === 'BOUNDED' ? r.maxLoss.amount() : null).toBe('495.00');
});

test('a limit is the fraction rounded down to the cent', () => {
  expect(limitOf(Money.parseAmount('USD', '25075.00'), Dec.parse('0.005')).amount()).toBe('125.37');
});
