/**
 * Every schema the pipeline emits, by file stem. A schema not listed here is not
 * emitted, so it has no JSON Schema and no pydantic model.
 *
 * `<stem>` becomes packages/core/schemas/generated/<stem>.schema.json and
 * py/core/src/granivan_core/generated/<stem with - as _>.py.
 */
import type { z } from 'zod';
import { ErrorCodeSchema } from './error-code.ts';
import { LedgerSynthetic } from './ledger-synthetic.ts';
import { LicenceClass } from './licence-class.ts';
import { LogLine } from './log-line.ts';
import { PipelineSample } from './pipeline-sample.ts';
import { QueueSample } from './queue-sample.ts';

// Literal keys (Step 0d2): ledger-record-types.ts names a schema by `keyof typeof SCHEMAS`.
export const SCHEMAS = {
  'error-code': ErrorCodeSchema,
  'ledger-synthetic': LedgerSynthetic,
  'licence-class': LicenceClass,
  'log-line': LogLine,
  'pipeline-sample': PipelineSample,
  'queue-sample': QueueSample,
} as const satisfies Readonly<Record<string, z.ZodType>>;
