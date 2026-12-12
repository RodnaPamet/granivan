// UI-25, §4.1, G1: every emitted JSON Schema maps to Swift exactly. No union without a
// discriminator, no unbounded union, no float, and no money field typed as a number.
import { readRepoFile, repoFiles } from '../helpers/repo-files.ts';
import { nameMarksMoney, nameWords, schemaMappabilityProblems } from './lib/schema-mappability.ts';

const rules = (schema: unknown): string[] => schemaMappabilityProblems(schema, 'planted.json').map((p) => `${p.rule} ${p.pointer}`);

const branch = (kind: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'object',
  properties: { kind: { type: 'string', const: kind }, ...extra },
  required: ['kind'],
});

describe('planted failures', () => {
  test('a oneOf without a discriminator fails', () => {
    expect(rules({ properties: { item: { oneOf: [branch('a'), branch('b')] } } })).toEqual([
      'union-without-discriminator /properties/item/oneOf',
    ]);
  });

  test('an anyOf without a discriminator fails, the nullable shape included', () => {
    expect(rules({ properties: { note: { anyOf: [{ type: 'object' }, { type: 'null' }] } } })).toEqual([
      'union-without-discriminator /properties/note/anyOf',
    ]);
  });

  test('a union whose branches do not pin distinct constants is unbounded', () => {
    const discriminator = { propertyName: 'kind' };
    expect(rules({ anyOf: [branch('a'), { type: 'object' }], discriminator })).toEqual(['unbounded-union /anyOf']);
    expect(rules({ oneOf: [branch('a'), branch('a')], discriminator })).toEqual(['unbounded-union /oneOf']);
    expect(rules({ oneOf: [], discriminator })).toEqual(['unbounded-union /oneOf']);
  });

  test('a branch reached through $ref is resolved before it is judged', () => {
    const schema = {
      $defs: { A: branch('a'), B: branch('b') },
      oneOf: [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/B' }],
      discriminator: { propertyName: 'kind' },
    };
    expect(rules(schema)).toEqual([]);
    expect(rules({ ...schema, $defs: { A: branch('a'), B: { type: 'object' } } })).toEqual(['unbounded-union /oneOf']);
  });

  test('a money field typed number fails, by name and by annotation', () => {
    expect(rules({ properties: { limit_price: { type: 'number' } } })).toEqual([
      'non-integer-number /properties/limit_price',
      'money-field-number /properties/limit_price',
    ]);
    expect(rules({ properties: { notionalUsd: { type: 'integer' } } })).toEqual(['money-field-number /properties/notionalUsd']);
    expect(rules({ properties: { x: { type: 'integer', 'x-granivan-kind': 'money' } } })).toEqual([
      'money-annotation-not-string /properties/x',
      'money-field-number /properties/x',
    ]);
  });

  test('a nullable decimal string passes; a nullable or listed non-string does not', () => {
    expect(rules({ properties: { bid: { type: ['string', 'null'], 'x-granivan-kind': 'price' } } })).toEqual([]);
    expect(rules({ properties: { x: { type: ['integer', 'null'], 'x-granivan-kind': 'money' } } })).toEqual([
      'money-annotation-not-string /properties/x',
      'money-field-number /properties/x',
    ]);
    expect(rules({ properties: { x: { type: ['string', 'integer'], 'x-granivan-kind': 'money' } } })).toEqual([
      'money-annotation-not-string /properties/x',
      'money-field-number /properties/x',
    ]);
  });

  test('an array of prices carries the field name to its items', () => {
    expect(rules({ properties: { price: { type: 'array', items: { type: 'integer' } } } })).toEqual([
      'money-field-number /properties/price/items',
    ]);
  });

  test('a number anywhere fails: JSON numbers in a hashed object are integers', () => {
    expect(rules({ properties: { count: { type: ['number', 'null'] } } })).toEqual(['non-integer-number /properties/count']);
  });

  test('an unknown kind in the annotation fails', () => {
    expect(rules({ properties: { x: { type: 'string', 'x-granivan-kind': 'cash' } } })).toEqual([
      'unknown-granivan-kind /properties/x',
    ]);
  });
});

describe('what the rules allow', () => {
  test('a discriminated union with distinct constants, decimal strings and integer counts', () => {
    const schema = {
      properties: {
        item: { oneOf: [branch('a', { price: { type: 'string', 'x-granivan-kind': 'price' } }), branch('b')], discriminator: { propertyName: 'kind' } },
        count: { type: 'integer' },
        pivot: { type: 'integer' },
        separate: { type: 'integer' },
      },
    };
    expect(rules(schema)).toEqual([]);
  });

  test('the name rule matches whole words only', () => {
    expect(nameWords('limitPriceUSD')).toEqual(['limit', 'price', 'usd']);
    expect(nameWords('IVRank')).toEqual(['iv', 'rank']);
    expect(nameWords('max_notional-usd')).toEqual(['max', 'notional', 'usd']);
    expect(['iv_rank', 'IVRank', 'fill_qty', 'premiumPaid', 'fx_rate'].every(nameMarksMoney)).toBe(true);
    expect(['pivot', 'separate', 'priced_at_count', 'derivative', 'prorate'].some(nameMarksMoney)).toBe(false);
  });
});

test('every emitted schema in the repository passes, and there is at least one', () => {
  const emitted = repoFiles().filter((f) => f.startsWith('packages/core/schemas/generated/') && f.endsWith('.schema.json'));
  expect(emitted.length).toBeGreaterThan(0);
  const problems = emitted.flatMap((f) => schemaMappabilityProblems(JSON.parse(readRepoFile(f)), f));
  expect(problems).toEqual([]);
});
