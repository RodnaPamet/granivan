/**
 * The error-code union (Step 0e, item 6) for the pipeline, so Python's ErrorCode is
 * generated from the one list in src/errors.ts.
 */
import { z } from 'zod';
import { ERROR_CODES } from '../src/errors.ts';

export const ErrorCodeSchema = z.enum(ERROR_CODES as [string, ...string[]]).meta({ title: 'ErrorCode' });
