/**
 * The payload of the ledger record type `ledger-synthetic` v1 (Step 0d, spec 2.8.1): the
 * one registered type of Step 0d, used by its tests and by 0H's timing seeds. Strict:
 * an unknown key is refused, so a schema never strips what the caller wrote.
 */
import { z } from 'zod';

export const LedgerSynthetic = z
  .object({
    kind: z.literal('SYNTHETIC'),
    note: z.string().min(1).max(32768),
    n: z.int().min(0).optional(),
  })
  .strict()
  .meta({ title: 'LedgerSynthetic' });
export type LedgerSynthetic = z.infer<typeof LedgerSynthetic>;
