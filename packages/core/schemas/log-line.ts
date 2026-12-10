/**
 * One log line (Step 0f, spec 2.5.1), for the pipeline: Python's generated `LogLine` has
 * the same field names as the TypeScript logger (src/observability/log.ts) by
 * construction, and both loggers' tests hold their output to it.
 *
 * Flat, no float, and no union of objects, so it maps to Swift (UI-25). A nullable enum
 * is a literal list with null in it, and a field value is one JSON Schema node with a
 * list of types: either way the emitted schema holds no anyOf.
 */
import { z } from 'zod';
import { ERROR_CODES } from '../src/errors.ts';
import { EVENT_NAME_MAX_LENGTH, EVENT_NAME_PATTERN, LOG_LEVELS } from '../src/observability/log.ts';

/** An Instant's canonical text: six fraction digits and a Z (src/instant.ts). */
const INSTANT_TEXT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/;

const isFieldValue = (v: unknown): boolean => v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isSafeInteger(v);

/** A string, a safe integer, a boolean or null; emitted as one node, `type: [string, integer, boolean, null]`. */
const LogFieldValue = z
  .any()
  .refine(isFieldValue, { message: 'a field value is a string, a safe integer, a boolean or null' })
  .meta({ type: ['string', 'integer', 'boolean', 'null'] });

/** A job's attempt number, or null; emitted as one node, `type: [integer, null]`. */
const Attempt = z
  .any()
  .refine((v: unknown) => v === null || (Number.isSafeInteger(v) && (v as number) >= 0), { message: 'an attempt is a non-negative integer or null' })
  .meta({ type: ['integer', 'null'], minimum: 0 });

export const LogLine = z
  .object({
    ts: z.string().regex(INSTANT_TEXT),
    level: z.enum(LOG_LEVELS),
    event: z.string().max(EVENT_NAME_MAX_LENGTH).regex(new RegExp(EVENT_NAME_PATTERN)),
    process: z.string(),
    binding: z.literal(['paper', 'live', null]),
    code: z.literal([...ERROR_CODES, null]),
    job: z.string().nullable(),
    job_id: z.string().nullable(),
    attempt: Attempt,
    trace_id: z.string().nullable(),
    span_id: z.string().nullable(),
    fields: z.record(z.string(), LogFieldValue),
  })
  .strict()
  .meta({ title: 'LogLine' });
export type LogLineSchema = z.infer<typeof LogLine>;
