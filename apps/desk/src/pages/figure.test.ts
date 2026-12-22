// Every figure a page shows renders through the display formatter (Step 1h item 2; §9.5): a
// missing value is "—" with its reason, never 0; a stale one shows its age; a price whose
// tick table the desk does not hold is "— TICK_TABLE_UNKNOWN", never a guessed scale. The
// missing vectors of evals/display/vectors.json render here exactly as the vectors say.
import { readFileSync } from 'node:fs';
import { REPO_ROOT } from '../../../../tests/helpers/repo-files.ts';
import type { Figure, PriceFigure } from '../contract.ts';
import { renderFigure } from './figure.ts';

const NO_AGE = { now: null, staleAfterS: null };
const TICK = { name: 'penny-all-prices', effective_from: '2026-11-16' };
const price = (value: PriceFigure['value'], tick = TICK): PriceFigure => ({ kind: 'price', instrument: { currency: 'USD', tick_table: tick }, value });

test('the missing vectors of evals/display/vectors.json render "— REASON"', () => {
  const doc = JSON.parse(readFileSync(`${REPO_ROOT}/evals/display/vectors.json`, 'utf8')) as { vectors: { kind: string; value: { state: string; reason?: string }; expected: string }[] };
  const missing = doc.vectors.filter((v) => (v.kind === 'quantity' || v.kind === 'price') && v.value.state === 'missing');
  expect(missing.length).toBeGreaterThan(0);
  for (const v of missing) {
    const f = (v.kind === 'quantity' ? { kind: 'quantity', instrument: null, value: v.value } : price(v.value as PriceFigure['value'])) as Figure;
    expect([v.expected, renderFigure(f, NO_AGE)]).toEqual([v.expected, v.expected]);
    expect(v.expected).toMatch(/^— [A-Z_]+$/);
  }
});

test('a present price renders at its table’s scale; a quantity is a signed count', () => {
  expect(renderFigure(price({ state: 'present', value: { currency: 'USD', price: '595.000' }, as_of: null }), NO_AGE)).toBe('595.00');
  expect(renderFigure(price({ state: 'present', value: { currency: 'USD', price: '0.125' }, as_of: null }), NO_AGE)).toBe('0.12');
  expect(renderFigure({ kind: 'quantity', instrument: null, value: { state: 'present', value: '0', as_of: null } }, NO_AGE)).toBe('0');
});

test('a missing value is "—" with its reason, never 0', () => {
  expect(renderFigure({ kind: 'quantity', instrument: null, value: { state: 'missing', reason: 'NOT_RECONCILED' } }, NO_AGE)).toBe('— NOT_RECONCILED');
  expect(renderFigure(price({ state: 'missing', reason: 'PRICE_UNREADABLE' }), NO_AGE)).toBe('— PRICE_UNREADABLE');
});

test('a figure older than stale_after shows its age; a fresh one does not', () => {
  const q = (asOf: string): Figure => ({ kind: 'quantity', instrument: null, value: { state: 'present', value: '2', as_of: asOf } });
  const ctx = { now: '2026-12-22T15:04:05.000000Z', staleAfterS: 60 };
  expect(renderFigure(q('2026-12-22T15:00:00.000000Z'), ctx)).toBe('+2 · 4m 05s old');
  expect(renderFigure(q('2026-12-22T15:03:30.000000Z'), ctx)).toBe('+2');
});

test('a tick table the desk does not hold is "— TICK_TABLE_UNKNOWN"', () => {
  expect(renderFigure(price({ state: 'present', value: { currency: 'USD', price: '1.25' }, as_of: null }, { name: 'test-xsp', effective_from: '2026-11-16' }), NO_AGE)).toBe('— TICK_TABLE_UNKNOWN');
});
