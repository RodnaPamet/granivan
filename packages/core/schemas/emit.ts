/**
 * Zod → JSON Schema (draft 2020-12), with two corrections so the output says what the
 * Swift generator needs (UI-25) and what §4.1 allows:
 *
 * - A discriminated union carries `discriminator: { propertyName }`. Zod writes the
 *   `oneOf` but not the keyword, and without it the Swift and Python generators see a
 *   plain union.
 * - An integer literal (`z.literal(1)`) is typed `integer`. Zod types it `number`,
 *   which the Swift generator maps to Double.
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
