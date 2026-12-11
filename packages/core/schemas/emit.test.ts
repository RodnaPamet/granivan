// The emitter's nullable correction (Step 0d2): a nullable integer, string or boolean is
// emitted as one node with a type list, never as an undiscriminated anyOf (UI-25). A
// nullable object is left as Zod wrote it, for the schema guard to judge.
import { z } from 'zod';
import { emitJsonSchema } from './emit.ts';

const field = (s: z.ZodType): unknown => (emitJsonSchema(z.strictObject({ f: s })) as { properties: { f: unknown } }).properties.f;

test('a constrained nullable integer or string becomes one node with a type list', () => {
  expect(field(z.int().min(0).nullable())).toEqual({ type: ['integer', 'null'], minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
  expect(field(z.string().min(1).max(3).nullable())).toEqual({ type: ['string', 'null'], minLength: 1, maxLength: 3 });
});

test('a bare nullable keeps the type list Zod writes', () => {
  expect(field(z.string().nullable())).toEqual({ type: ['string', 'null'] });
});

test('a nullable object is left as an anyOf', () => {
  expect(field(z.strictObject({ a: z.string().min(1) }).nullable())).toHaveProperty('anyOf');
});
