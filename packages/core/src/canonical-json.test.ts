// Canonical JSON: the TypeScript-only refusals, and properties over generated values.
import * as fc from 'fast-check';
import {
  CANONICAL_VALUE_REFUSED,
  CanonicalJsonError,
  MAX_CANONICAL_INTEGER,
  MAX_DEPTH,
  canonicalJson,
  canonicalJsonText,
  compareUtf16,
} from './canonical-json.ts';
import { parseJson } from './json-parse.ts';

function codeOf(value: unknown): string {
  try {
    canonicalJson(value);
  } catch (e) {
    if (e instanceof CanonicalJsonError) return e.code;
    throw e;
  }
  return 'ACCEPTED';
}

describe('values with no canonical form are refused, never written as null', () => {
  class Point {
    x = 1;
  }
  const sparse: unknown[] = [1];
  sparse[2] = 3;
  const extra = Object.assign([1, 2], { note: 'x' });
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;

  test.each<[string, unknown]>([
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['-Infinity', -Infinity],
    ['-0', -0],
    ['-0 in an array', [-0]],
    ['a non-integer number', 0.5],
    ['2^53', MAX_CANONICAL_INTEGER + 1],
    ['undefined', undefined],
    ['undefined as an object value', { a: undefined }],
    ['undefined in an array', [undefined]],
    ['a function', () => 1],
    ['a symbol', Symbol('s')],
    ['a BigInt', 1n],
    ['a Date', new Date(0)],
    ['a Map', new Map([['a', 1]])],
    ['a Set', new Set([1])],
    ['a class instance', new Point()],
    ['a typed array', new Uint8Array(1)],
    ['a boxed number', Object(1) as unknown],
    ['an object with a symbol key', { [Symbol('k')]: 1 }],
    ['a sparse array', sparse],
    ['an array with an extra property', extra],
    ['a lone surrogate', '\ud800'],
    ['a lone surrogate in a key', { '\udc00': 1 }],
    ['a cycle', cyclic],
  ])('%s', (_name, value) => {
    expect(codeOf(value)).toBe(CANONICAL_VALUE_REFUSED);
  });

  test('2^53 - 1 is accepted and 2^53 is refused, both signs', () => {
    expect(canonicalJsonText(MAX_CANONICAL_INTEGER)).toBe('9007199254740991');
    expect(canonicalJsonText(-MAX_CANONICAL_INTEGER)).toBe('-9007199254740991');
    expect(codeOf(-(MAX_CANONICAL_INTEGER + 1))).toBe(CANONICAL_VALUE_REFUSED);
  });

  test(`nesting ${MAX_DEPTH} deep is accepted and one more is refused`, () => {
    const nest = (n: number): unknown => (n === 0 ? [] : [nest(n - 1)]);
    expect(codeOf(nest(MAX_DEPTH - 1))).toBe('ACCEPTED');
    expect(codeOf(nest(MAX_DEPTH))).toBe(CANONICAL_VALUE_REFUSED);
  });

  test('an object with a null prototype is a plain object', () => {
    const o = Object.create(null) as Record<string, unknown>;
    o.b = 1;
    o.a = 2;
    expect(canonicalJsonText(o)).toBe('{"a":2,"b":1}');
  });
});

test('keys sort by UTF-16 code units, not by code points', () => {
  expect(['ｱ', '\u{1F600}'].sort(compareUtf16)).toEqual(['\u{1F600}', 'ｱ']);
  expect(canonicalJsonText({ 'ｱ': 1, '\u{1F600}': 2 })).toBe('{"\u{1F600}":2,"ｱ":1}');
});

// Generated canonical values: no float, no lone surrogate, integers within 2^53.
const key = fc.string({ unit: 'grapheme', maxLength: 6 });
const leaf = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.integer({ min: -MAX_CANONICAL_INTEGER, max: MAX_CANONICAL_INTEGER }).filter((n) => !Object.is(n, -0)),
  fc.string({ unit: 'grapheme', maxLength: 12 }),
);
const { value: canonicalValue } = fc.letrec((tie) => ({
  value: fc.oneof({ depthSize: 'small' }, leaf, tie('array'), tie('object')),
  array: fc.array(tie('value'), { maxLength: 4 }),
  object: fc.dictionary(key, tie('value'), { maxKeys: 4 }),
}));

function reorderKeys(value: unknown, reverse: boolean): unknown {
  if (Array.isArray(value)) return value.map((v) => reorderKeys(v, reverse));
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (reverse) entries.reverse();
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) Object.defineProperty(out, k, { value: reorderKeys(v, reverse), enumerable: true, writable: true, configurable: true });
    return out;
  }
  return value;
}

describe('properties', () => {
  test('output does not change when keys are inserted in another order', async () => {
    await fc.assert(
      fc.property(canonicalValue, (v) => {
        expect(canonicalJsonText(reorderKeys(v, true))).toBe(canonicalJsonText(v));
      }),
    );
  });

  test('parsing the output and canonicalising again gives the same bytes', async () => {
    await fc.assert(
      fc.property(canonicalValue, (v) => {
        const bytes = canonicalJson(v);
        const again = canonicalJson(parseJson(new TextDecoder().decode(bytes)));
        expect(Buffer.from(again).equals(Buffer.from(bytes))).toBe(true);
      }),
    );
  });

  test('the output is JSON that JSON.parse reads back to the same value', async () => {
    await fc.assert(
      fc.property(canonicalValue, (v) => {
        expect(JSON.parse(canonicalJsonText(v))).toEqual(v);
      }),
    );
  });
});
