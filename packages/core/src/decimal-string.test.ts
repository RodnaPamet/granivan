// The decimal-string grammar: exactly -?(0|[1-9][0-9]*)(\.[0-9]+)? without a negative zero.
import * as fc from 'fast-check';
import { isDecimalString } from './decimal-string.ts';

const GRAMMAR = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;
const isNegativeZero = (s: string): boolean => /^-0(\.0+)?$/.test(s);

test('the look-around-free pattern equals the grammar minus negative zero, on grammar-shaped strings', async () => {
  const digits = fc.string({ unit: fc.constantFrom('0', '1', '9'), maxLength: 4 });
  const shaped = fc
    .tuple(fc.constantFrom('', '-', '+'), digits, fc.constantFrom('', '.'), digits)
    .map(([sign, int, dot, frac]) => `${sign}${int}${dot}${frac}`);
  await fc.assert(
    fc.property(shaped, (s) => {
      expect(isDecimalString(s)).toBe(GRAMMAR.test(s) && !isNegativeZero(s));
    }),
  );
});

test('the pattern equals the grammar minus negative zero, on any string', async () => {
  await fc.assert(
    fc.property(fc.string({ maxLength: 8 }), (s) => {
      expect(isDecimalString(s)).toBe(GRAMMAR.test(s) && !isNegativeZero(s));
    }),
  );
});

test('a value that is not a string is never a decimal string', () => {
  for (const v of [0, 1.5, null, undefined, 1n, ['1']]) expect(isDecimalString(v)).toBe(false);
});
