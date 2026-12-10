// Runs every vector of evals/display/vectors.json through packages/core's formatter. Its
// twin is py/core/tests/test_display_vectors.py, and the Swift client will read the same
// file. Each vector is (value, instrument, kind, context) and the string every client
// renders for it; each refusal must be DISPLAY_INPUT_INVALID.
import doc from '../../../evals/display/vectors.json';
import tickTablesDoc from '../../../evals/money/tick-tables.json';
import { DISPLAY_INPUT_INVALID, DisplayError, formatDisplayVector } from './display.ts';
import { TickTableRegistry } from './tick-table.ts';

type DisplayVector = { id: string; name: string; value: unknown; instrument: unknown; kind: unknown; context: unknown };

const registry = TickTableRegistry.fromJson(tickTablesDoc);
const tuple = (v: DisplayVector) => ({ value: v.value, instrument: v.instrument, kind: v.kind, context: v.context });
const accepted = doc.vectors as (DisplayVector & { expected: string })[];
const refused = doc.refused as (DisplayVector & { code: string })[];

test('the file holds at least 30 vectors and no JSON number or boolean', () => {
  expect(doc.format).toBe('granivan.display-vectors/1');
  expect(doc.tick_tables).toBe('evals/money/tick-tables.json');
  expect(accepted.length).toBeGreaterThanOrEqual(30);
  const bad: string[] = [];
  const walk = (x: unknown, path: string): void => {
    if (typeof x === 'number' || typeof x === 'boolean') bad.push(path);
    else if (Array.isArray(x)) x.forEach((y, i) => walk(y, `${path}[${i}]`));
    else if (typeof x === 'object' && x !== null) for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`);
  };
  walk(doc, '$');
  expect(bad).toEqual([]);
});

test.each(accepted.map((v) => [`${v.id} ${v.name}`, v] as const))('%s', (_, v) => {
  expect(formatDisplayVector(tuple(v), registry)).toBe(v.expected);
});

test.each(refused.map((v) => [`${v.id} ${v.name}`, v] as const))('refuses %s', (_, v) => {
  expect(v.code).toBe(DISPLAY_INPUT_INVALID);
  expect(() => formatDisplayVector(tuple(v), registry)).toThrow(DisplayError);
});

test('an amount given as a JSON number is refused (kept out of the file, which holds no numbers)', () => {
  const v = { value: { state: 'present', value: { amount: 125, currency: 'USD' }, as_of: null }, instrument: null, kind: 'money', context: { surface: 'text', now: null, stale_after_s: null } };
  expect(() => formatDisplayVector(v, registry)).toThrow(DisplayError);
});

test('a missing value never renders a digit (H10): every reason code is [A-Z_] by construction', () => {
  const missing = accepted.filter((v) => (v.value as { state: string }).state === 'missing');
  expect(missing.length).toBeGreaterThanOrEqual(4);
  for (const v of missing) {
    expect(v.expected.startsWith('— ')).toBe(true);
    expect(v.expected).not.toMatch(/[0-9]/);
  }
});

test('every rendered figure uses ASCII digits and the one minus glyph, U+2212 (tabular rendering needs both)', () => {
  for (const v of accepted) {
    expect(v.expected).not.toMatch(/-/);
    expect(v.expected).not.toMatch(/[^\x20-\x7e−—·]/);
  }
});
