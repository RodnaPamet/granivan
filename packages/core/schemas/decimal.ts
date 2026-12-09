/**
 * The Zod helper for decimal strings (architecture §4.1, G1, UI-25).
 *
 * Every money, price, quantity, rate or IV field in a schema is written with this
 * helper. It validates the decimal-string grammar and writes `x-granivan-kind` into
 * the emitted JSON Schema, so the schema guard can refuse a `number` on that field:
 * the Swift generator maps `number` to Double (UI-25), and a money field must never
 * become a float.
 */
import { z } from 'zod';
import { DECIMAL_STRING_PATTERN } from '../src/decimal-string.ts';

export const GRANIVAN_KINDS = ['money', 'price', 'quantity', 'rate', 'iv'] as const;
export type GranivanKind = (typeof GRANIVAN_KINDS)[number];

/** The JSON Schema keyword the decimal helper writes, read by the schema guard. */
export const GRANIVAN_KIND_KEYWORD = 'x-granivan-kind';

export function decimalString(kind: GranivanKind): z.ZodString {
  return z
    .string()
    .regex(new RegExp(DECIMAL_STRING_PATTERN))
    .meta({ [GRANIVAN_KIND_KEYWORD]: kind });
}
