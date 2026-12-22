// The Executor's own structure arithmetic for the hard caps (Step 1e item 7; §6.4.4; G2, G15):
// a known worst case per structure and a sign check. The SPY 575/570 put credit vertical at
// 0.15: (5.00 − 0.15) × 100 = 485.00 per combination.
import { ContractId, Quantity } from '@granivan/core';
import { seedContract } from '../../validator/tests/scenario.ts';
import { maxLossAt, notDefinedRisk, widthOf, type CapLeg } from './arithmetic.ts';
import { usd } from './venue-quote.ts';

const c = (strike: string, over: Record<string, unknown> = {}) => ContractId.parseAs('USD', { ...seedContract(strike), ...over });
const put = (strike: string) => c(strike);
const call = (strike: string) => c(strike, { right: 'CALL' });
const qty = (n: string) => Quantity.parse('CONTRACT', n);

const PUT_CREDIT: CapLeg[] = [
  { contract: put('575.000'), side: 'SELL', ratio: 1 },
  { contract: put('570.000'), side: 'BUY', ratio: 1 },
];

test('a put credit vertical: width less the credit, times the multiplier and the quantity', () => {
  expect(maxLossAt(PUT_CREDIT, qty('1'), usd('0.15'))?.toJSON()).toEqual({ amount: '485.00', currency: 'USD' });
  expect(maxLossAt(PUT_CREDIT, qty('3'), usd('0.15'))?.toJSON()).toEqual({ amount: '1455.00', currency: 'USD' });
});

test('a debit vertical loses its debit; the sign of the premium matters', () => {
  const debit: CapLeg[] = [
    { contract: put('575.000'), side: 'BUY', ratio: 1 },
    { contract: put('570.000'), side: 'SELL', ratio: 1 },
  ];
  expect(maxLossAt(debit, qty('1'), usd('-1.20'))?.toJSON()).toEqual({ amount: '120.00', currency: 'USD' });
  // The same legs entered at a credit of 1.20 (impossible in the market) cannot lose.
  expect(maxLossAt(debit, qty('1'), usd('1.20'))?.toJSON()).toEqual({ amount: '0.00', currency: 'USD' });
});

test('a call credit vertical and an iron condor', () => {
  const callCredit: CapLeg[] = [
    { contract: call('580.000'), side: 'SELL', ratio: 1 },
    { contract: call('585.000'), side: 'BUY', ratio: 1 },
  ];
  expect(maxLossAt(callCredit, qty('1'), usd('0.40'))?.toJSON()).toEqual({ amount: '460.00', currency: 'USD' });
  expect(maxLossAt([...PUT_CREDIT, ...callCredit], qty('1'), usd('0.55'))?.toJSON()).toEqual({ amount: '445.00', currency: 'USD' });
});

test('naked shorts, mixed expiries and mixed underlyings are not defined risk', () => {
  expect(notDefinedRisk([{ contract: put('575.000'), side: 'SELL', ratio: 1 }])).toMatch(/more short than long/);
  expect(notDefinedRisk([{ contract: put('575.000'), side: 'SELL', ratio: 2 }, { contract: put('570.000'), side: 'BUY', ratio: 1 }])).toMatch(/more short than long/);
  expect(notDefinedRisk([{ contract: put('575.000'), side: 'SELL', ratio: 1 }, { contract: c('570.000', { expiry: '2027-01-15' }), side: 'BUY', ratio: 1 }])).toMatch(/expiry/);
  expect(notDefinedRisk(PUT_CREDIT)).toBeNull();
  expect(maxLossAt([{ contract: put('575.000'), side: 'SELL', ratio: 1 }], qty('1'), usd('1.00'))).toBeNull();
});

test('the width is the widest strike distance', () => {
  expect(widthOf(PUT_CREDIT).text()).toBe('5.000');
});
