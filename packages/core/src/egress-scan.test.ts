// T30 (Step 0f, spec 2.8.2, 2.8.4): the egress scanner passes evals/egress-scan/vectors.json
// and evals/secret-patterns/vectors.json, returns rule ids only, and treats what it cannot
// read (too deep, a cycle, a value that is not plain data) as a hit. Python's twin is
// py/core/tests/test_egress_scan.py, over the same files.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as fc from 'fast-check';
import { EGRESS_DEPTH_RULE, EGRESS_RULE_IDS, EGRESS_SCAN_MAX_DEPTH, EGRESS_UNSCANNABLE_RULE, normaliseForScan, scan } from './egress-scan.ts';
import { SECRET_RULES } from './generated/secret-patterns.ts';

const ROOT = resolve(__dirname, '..', '..', '..');

interface HitVector {
  name: string;
  value: unknown;
  fill?: Record<string, string[]>;
  rules: string[];
}
interface EgressVectors {
  format: string;
  hit: HitVector[];
  clean: { name: string; value: unknown }[];
  secret_pattern_vectors_folded: { name: string; rules: string[] }[];
}
interface SecretVectors {
  must_fire: { name: string; rules: string[]; parts: string[] }[];
  must_not_fire: { name: string; text: string }[];
}

const vectors = JSON.parse(readFileSync(resolve(ROOT, 'evals/egress-scan/vectors.json'), 'utf8')) as EgressVectors;
const secretVectors = JSON.parse(readFileSync(resolve(ROOT, 'evals/secret-patterns/vectors.json'), 'utf8')) as SecretVectors;

/** Each token of `fill`, in every key and string leaf, replaced by its parts joined. */
function filled(value: unknown, fill: Record<string, string[]>): unknown {
  const text = (s: string): string => Object.entries(fill).reduce((acc, [token, parts]) => acc.split(token).join(parts.join('')), s);
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) return value.map((v) => filled(v, fill));
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [text(k), filled(v, fill)]));
  return value;
}

const nest = (depth: number, leaf: unknown): unknown => {
  let v = leaf;
  for (let i = 0; i < depth; i++) v = [v];
  return v;
};

test('the vector file names its format', () => {
  expect(vectors.format).toBe('granivan.egress-scan-vectors/1');
});

test.each(vectors.hit.map((v) => [v.name, v] as const))('hit: %s', (_name, v) => {
  expect(scan(filled(v.value, v.fill ?? {}))).toEqual(v.rules);
});

test.each(vectors.clean.map((v) => [v.name, v.value] as const))('clean: %s', (_name, value) => {
  expect(scan(value)).toEqual([]);
});

test('every secret rule is fired by some hit vector or 0a2 must_fire text', () => {
  const fired = new Set([...vectors.hit.flatMap((v) => v.rules), ...secretVectors.must_fire.flatMap((v) => v.rules)]);
  for (const r of SECRET_RULES) expect([r.id, fired.has(r.id)]).toEqual([r.id, true]);
});

describe('evals/secret-patterns/vectors.json through scan()', () => {
  test.each(secretVectors.must_fire.map((v) => [v.name, v] as const))('fires: %s', (_name, v) => {
    expect(scan(v.parts.join(''))).toEqual([...v.rules].sort());
  });

  const folded = new Map(vectors.secret_pattern_vectors_folded.map((f) => [f.name, f.rules]));
  test.each(secretVectors.must_not_fire.map((v) => [v.name, v] as const))('does not fire unless NFKC folds it: %s', (name, v) => {
    expect(scan(v.text)).toEqual(folded.get(name) ?? []);
    expect(scan({ note: v.text })).toEqual(folded.get(name) ?? []);
  });

  test('every folded name is a must_not_fire vector', () => {
    const names = new Set(secretVectors.must_not_fire.map((v) => v.name));
    for (const name of folded.keys()) expect([name, names.has(name)]).toEqual([name, true]);
  });
});

describe('what it cannot read is a hit, never a pass', () => {
  test(`depth ${EGRESS_SCAN_MAX_DEPTH} is scanned, ${EGRESS_SCAN_MAX_DEPTH + 1} is the depth rule`, () => {
    expect(scan(nest(EGRESS_SCAN_MAX_DEPTH, 'x'))).toEqual([]);
    expect(scan(nest(EGRESS_SCAN_MAX_DEPTH + 1, 'x'))).toEqual([EGRESS_DEPTH_RULE]);
  });

  test('a cycle', () => {
    const a: Record<string, unknown> = { b: 1 };
    a['self'] = a;
    expect(scan(a)).toEqual([EGRESS_UNSCANNABLE_RULE]);
    const list: unknown[] = [];
    list.push(list);
    expect(scan(list)).toEqual([EGRESS_UNSCANNABLE_RULE]);
  });

  test('the same object twice, not nested in itself, is no cycle', () => {
    const shared = { a: 'x' };
    expect(scan({ one: shared, two: shared, list: [shared, shared] })).toEqual([]);
  });

  test.each([
    ['a function', { f: () => 1 }],
    ['a symbol', { s: Symbol('x') }],
    ['a symbol key', { [Symbol('x')]: 'y' }],
    ['a Map', new Map([['a', 'b']])],
    ['a Date', { at: new Date(0) }],
    ['a class instance', { x: new (class Thing { readonly n = 1; })() }],
    ['a Buffer', Buffer.from('x')],
    ['an array subclass', new (class Arr extends Array<unknown> {})()],
    ['a getter that throws', Object.defineProperty({}, 'boom', { enumerable: true, get: () => { throw new Error('no'); } })],
  ])('%s', (_name, value) => {
    expect(scan(value)).toEqual([EGRESS_UNSCANNABLE_RULE]);
  });

  test('undefined carries nothing and is skipped; an object with a null prototype is plain', () => {
    expect(scan(undefined)).toEqual([]);
    expect(scan({ a: undefined })).toEqual([]);
    const bare = Object.create(null) as Record<string, unknown>;
    bare['note'] = 'hello';
    expect(scan(bare)).toEqual([]);
  });
});

describe('ids only', () => {
  const jsonValue = fc.jsonValue({ maxDepth: 4 });

  test('every result is a known rule id, sorted and unique, for any JSON value', async () => {
    await fc.assert(
      fc.property(jsonValue, (value) => {
        const ids = scan(value);
        expect(ids.every((id) => EGRESS_RULE_IDS.includes(id))).toBe(true);
        expect([...ids]).toEqual([...new Set(ids)].sort());
      }),
      { numRuns: 300 },
    );
  });

  test('a planted secret is reported by id, and no returned string holds the secret text', () => {
    const secret = ['FakeBearer0', 'Example0Token0001'].join('');
    const ids = scan({ authorization: `Bearer ${secret}` });
    expect(ids).toEqual(['bearer-token']);
    for (const id of ids) expect(id.includes(secret) || secret.includes(id)).toBe(false);
  });
});

describe('normalisation', () => {
  test(`U+180E is a format character (Cf) in this runtime (Node ${process.version}, Unicode ${process.versions.unicode})`, () => {
    expect(/^\p{Cf}$/u.test('\u180E')).toBe(true);
  });

  test('each listed control is removed, and NFKC folds full-width letters', () => {
    const controls = ['\u00AD', '\u180E', '\u200B', '\u200F', '\u202A', '\u202E', '\u2060', '\u2064', '\u2066', '\u2069', '\uFEFF'];
    for (const c of controls) expect(normaliseForScan(`a${c}b`)).toBe('ab');
    expect(normaliseForScan('\uFF21\uFF30\uFF23\uFF21')).toBe('APCA');
    expect(normaliseForScan('\u212A')).toBe('K');
  });

  test('no base64 is decoded: an encoded secret is not reported', () => {
    const encoded = Buffer.from(['APCA_API_K', 'EY_ID=PKFAKE0KEYID0EXAMPLE'].join('')).toString('base64');
    expect(scan({ blob: encoded })).toEqual([]);
  });
});
