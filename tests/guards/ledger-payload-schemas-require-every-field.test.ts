// Step 0d2, spec 2.12: every property of every registered ledger record type's payload schema
// is required, with no default, and no object takes extra keys. Absence is written as
// `.nullable()`. Otherwise a Zod `.optional()` field (which refuses null) and its generated
// pydantic twin (which accepts null) disagree on which records are valid, and the two
// languages' sealers would accept different payloads into one chain.
// The population is LEDGER_RECORD_TYPE_TABLE, through the schemas the pipeline emits.
import { z } from 'zod';
import { emitJsonSchema } from '../../packages/core/schemas/emit.ts';
import { SCHEMAS } from '../../packages/core/schemas/index.ts';
import { LEDGER_RECORD_TYPE_TABLE } from '../../packages/core/schemas/ledger-record-types.ts';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Every object node of a JSON Schema: its properties all required, none with a default, no extra keys. */
export function requiredFieldProblems(schema: Json, where = '$'): string[] {
  if (schema === null || typeof schema !== 'object') return [];
  if (Array.isArray(schema)) return schema.flatMap((s, i) => requiredFieldProblems(s, `${where}[${String(i)}]`));
  const out: string[] = [];
  if (Object.hasOwn(schema, 'default')) out.push(`${where} has a default`);
  const props = schema['properties'];
  if (props !== undefined && props !== null && typeof props === 'object' && !Array.isArray(props)) {
    const keys = Object.keys(props).sort();
    const req = Array.isArray(schema['required']) ? (schema['required'] as Json[]).map(String).sort() : [];
    for (const k of keys) if (!req.includes(k)) out.push(`${where}.${k} is not required`);
    if (schema['additionalProperties'] !== false) out.push(`${where} allows additional properties`);
  }
  for (const [k, v] of Object.entries(schema)) out.push(...requiredFieldProblems(v, k === 'properties' ? where : `${where}.${k}`));
  return out;
}

test('the population: every table entry names a schema of SCHEMAS', () => {
  expect(LEDGER_RECORD_TYPE_TABLE.length).toBeGreaterThanOrEqual(2);
  for (const e of LEDGER_RECORD_TYPE_TABLE) expect(Object.hasOwn(SCHEMAS, e.schema)).toBe(true);
});

test.each(LEDGER_RECORD_TYPE_TABLE.map((e) => [e.type, e.schema] as const))('%s (%s): every field required, no default, no extra keys', (_type, schema) => {
  expect(requiredFieldProblems(emitJsonSchema(SCHEMAS[schema]) as Json)).toEqual([]);
});

describe('planted', () => {
  const emit = (s: z.ZodType) => emitJsonSchema(s) as Json;
  test('an optional property is flagged', () => {
    expect(requiredFieldProblems(emit(z.object({ a: z.string(), b: z.string().optional() }).strict()))).toEqual(['$.b is not required']);
  });
  test('a default is flagged', () => {
    expect(requiredFieldProblems(emit(z.object({ a: z.string().default('x') }).strict()))).toContainEqual(expect.stringMatching(/default/));
  });
  test('a nested optional property is flagged, and a non-strict object too', () => {
    expect(requiredFieldProblems(emit(z.object({ o: z.object({ x: z.int().optional() }).strict() }).strict()))).toEqual(['$.o.x is not required']);
    // The emitter closes every object, so an open one is planted as JSON Schema directly.
    expect(requiredFieldProblems({ type: 'object', properties: { a: { type: 'string' } }, required: ['a'] })).toEqual(['$ allows additional properties']);
  });
  test('a nullable required property passes', () => {
    expect(requiredFieldProblems(emit(z.object({ n: z.int().min(0).nullable() }).strict()))).toEqual([]);
  });
  test("0d's original synthetic schema, with `n` optional, is flagged", () => {
    const original = z.object({ kind: z.literal('SYNTHETIC'), note: z.string().min(1).max(32768), n: z.int().min(0).optional() }).strict();
    expect(requiredFieldProblems(emit(original))).toEqual(['$.n is not required']);
  });
});
