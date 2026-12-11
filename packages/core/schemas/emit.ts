/**
 * Zod → JSON Schema (draft 2020-12), with three corrections so the output says what the
 * Swift generator needs (UI-25) and what §4.1 allows:
 *
 * - A discriminated union carries `discriminator: { propertyName }`. Zod writes the
 *   `oneOf` but not the keyword, and without it the Swift and Python generators see a
 *   plain union.
 * - An integer literal (`z.literal(1)`) is typed `integer`. Zod types it `number`,
 *   which the Swift generator maps to Double.
 * - A nullable of one scalar node (`z.int().min(0).nullable()`) is that node with
 *   `type: [T, "null"]`. Zod writes an `anyOf` of the node and `{type: "null"}` when the
 *   node carries constraints, and an `anyOf` without a discriminator is not mappable;
 *   for a bare node Zod already writes the type list. The two forms accept the same
 *   values: a numeric or string keyword does not apply to null (Step 0d2).
 *
 * Everything else is Zod's own output. The schema guard
 * (tests/guards/generated-schemas-are-swift-mappable.test.ts) checks the result.
 */
import { z } from 'zod';

type JsonObject = Record<string, unknown>;

interface ZodDefView {
  readonly type: string;
  readonly discriminator?: string;
  readonly values?: readonly unknown[];
}

function defOf(schema: unknown): ZodDefView {
  return (schema as { _zod: { def: ZodDefView } })._zod.def;
}

const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The node types a nullable is collapsed for: an object or array keeps Zod's anyOf. */
const SCALAR_TYPES: readonly string[] = ['integer', 'string', 'boolean'];

/** `anyOf: [{type: T, ...k}, {type: "null"}]` → `{type: [T, "null"], ...k}`, when T is a scalar type. */
function collapseNullable(json: JsonObject): void {
  const branches = json.anyOf;
  if (!Array.isArray(branches) || branches.length !== 2) return;
  const [value, nil] = branches as unknown[];
  if (!isObject(value) || !isObject(nil) || Object.keys(nil).length !== 1 || nil.type !== 'null') return;
  if (typeof value.type !== 'string' || !SCALAR_TYPES.includes(value.type)) return;
  if (['anyOf', 'oneOf', 'allOf', '$ref', 'const', 'enum'].some((k) => k in value)) return;
  delete json.anyOf;
  Object.assign(json, value, { type: [value.type, 'null'] });
}

export function emitJsonSchema(schema: z.ZodType): JsonObject {
  return z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    unrepresentable: 'throw',
    override: (ctx) => {
      const def = defOf(ctx.zodSchema);
      const json = ctx.jsonSchema as JsonObject;
      if (def.type === 'union' && typeof def.discriminator === 'string') {
        if (Array.isArray(json.anyOf) && !Array.isArray(json.oneOf)) {
          json.oneOf = json.anyOf;
          delete json.anyOf;
        }
        json.discriminator = { propertyName: def.discriminator };
      }
      if (def.type === 'nullable') collapseNullable(json);
      if (def.type === 'literal' && json.type === 'number' && (def.values ?? []).every((v) => Number.isInteger(v))) {
        json.type = 'integer';
      }
    },
  }) as JsonObject;
}

/** The emitted schema as the file the pipeline writes: two-space JSON and a final newline. */
export function emitJsonSchemaText(schema: z.ZodType): string {
  return `${JSON.stringify(emitJsonSchema(schema), null, 2)}\n`;
}
