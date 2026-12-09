/**
 * A sample schema that proves the pipeline end to end: Zod, then JSON Schema
 * (draft 2020-12), then pydantic v2 models. It is not a product contract; the first
 * real ones arrive with Phase 1. It holds one of each construct the pipeline must
 * carry: a discriminated union, decimal strings of two kinds, a bounded integer, an
 * integer literal and an optional field.
 */
import { z } from 'zod';
import { decimalString } from './decimal.ts';

const QuoteItem = z
  .object({
    kind: z.literal('quote'),
    bid: decimalString('price'),
    ask: decimalString('price'),
    size: decimalString('quantity'),
  })
  .meta({ title: 'PipelineSampleQuote' });

const NoteItem = z
  .object({
    kind: z.literal('note'),
    text: z.string().min(1).max(200),
    count: z.int().min(0),
    tag: z.string().optional(),
  })
  .meta({ title: 'PipelineSampleNote' });

export const PipelineSample = z
  .object({
    schema_version: z.literal(1),
    account_alias: z.string().min(1),
    item: z.discriminatedUnion('kind', [QuoteItem, NoteItem]),
  })
  .meta({ title: 'PipelineSample' });

export type PipelineSample = z.infer<typeof PipelineSample>;
