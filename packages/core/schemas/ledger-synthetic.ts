/**
 * The payload of the ledger record type `ledger-synthetic` v1 (Step 0d, spec 2.8.1): the
 * one registered type of Step 0d, used by its tests and by 0H's timing seeds. Strict:
 * an unknown key is refused, so a schema never strips what the caller wrote. Every field
 * is required (Step 0d2, spec 2.12): `n` is written as null when absent, so Zod and the
 * generated pydantic model agree on `{"n": null}`.
 */
import { z } from 'zod';

export const LedgerSynthetic = z
  .object({
    kind: z.literal('SYNTHETIC'),
    note: z.string().min(1).max(32768),
    n: z.int().min(0).nullable(),
  })
  .strict()
  .meta({ title: 'LedgerSynthetic' });
export type LedgerSynthetic = z.infer<typeof LedgerSynthetic>;
