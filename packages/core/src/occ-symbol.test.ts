// The OCC symbol parser and formatter beyond the shared vectors: round-trip properties
// for each source in the form MK-28 says it sends, and the import graph that keeps a
// ContractId from ever being built out of a symbol (H6).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fc from 'fast-check';
import ts from 'typescript';
import { REPO_ROOT } from '../../../tests/helpers/repo-files.ts';
import { Dec } from './decimal.ts';
import { CalendarDate } from './instant.ts';
import { OCC_SYMBOL_SOURCE_FORMS, formatOccSymbol, parseOccSymbolFrom, type OccSymbol, type OccSymbolSource } from './occ-symbol.ts';

const SOURCES = Object.keys(OCC_SYMBOL_SOURCE_FORMS) as OccSymbolSource[];
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');

const symbol: fc.Arbitrary<OccSymbol> = fc.record({
  root: fc.array(fc.constantFrom(...ALNUM), { minLength: 1, maxLength: 6 }).map((cs) => cs.join('')),
  expiry: fc.integer({ min: CalendarDate.parse('2000-01-01').epochDay(), max: CalendarDate.parse('2099-12-31').epochDay() }).map((d) => CalendarDate.fromEpochDay(d)),
  right: fc.constantFrom('CALL' as const, 'PUT' as const),
  strike: fc.bigInt({ min: 0n, max: 99_999_999n }).map((n) => Dec.fromUnscaled(n, 3)),
});

const same = (a: OccSymbol, b: OccSymbol): boolean =>
  a.root === b.root && a.expiry.equals(b.expiry) && a.right === b.right && a.strike.equals(b.strike);

test.each(SOURCES)('parse(format(s)) is s for source %s', async (source) => {
  const form = OCC_SYMBOL_SOURCE_FORMS[source];
  await fc.assert(fc.property(symbol, (s) => expect(same(parseOccSymbolFrom(source, formatOccSymbol(s, form)), s)).toBe(true)));
});

test.each(SOURCES)('format(parse(t)) is t for source %s', async (source) => {
  const form = OCC_SYMBOL_SOURCE_FORMS[source];
  await fc.assert(
    fc.property(symbol, (s) => {
      const text = formatOccSymbol(s, form);
      expect(formatOccSymbol(parseOccSymbolFrom(source, text), form)).toBe(text);
    }),
  );
});

test('compact is accepted only from a source MK-28 says sends it', () => {
  expect(Object.entries(OCC_SYMBOL_SOURCE_FORMS).filter(([, f]) => f === 'COMPACT').map(([s]) => s)).toEqual(['alpaca']);
  expect(() => parseOccSymbolFrom('ibkr_fix', 'XSP271217P00555000')).toThrow(/OCC_SYMBOL_INVALID/);
});

test('a parsed symbol carries no multiplier, style or settlement (H6)', () => {
  const parsed = parseOccSymbolFrom('cboe', 'XSP   271217P00555000');
  expect(Object.keys(parsed).sort()).toEqual(['expiry', 'right', 'root', 'strike']);
});

test('occ-symbol.ts does not import contract-id.ts, so it can never build a ContractId (H6)', () => {
  const text = readFileSync(join(REPO_ROOT, 'packages/core/src/occ-symbol.ts'), 'utf8');
  const imports = ts.preProcessFile(text, true, true).importedFiles.map((f) => f.fileName);
  expect(imports.length).toBeGreaterThan(0);
  expect(imports.filter((i) => /contract-id/.test(i))).toEqual([]);
});
