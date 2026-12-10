// validator-review-<binding>: the gate's reviewer. No key, no ledger in Step 0e.
import { z } from 'zod';
import { orderPathShape, type ProfileSchemas } from './common.ts';

export const validatorReviewSchemas: ProfileSchemas = {
  dev: z.strictObject(orderPathShape('dev')),
  paper: z.strictObject(orderPathShape('paper')),
  live: z.strictObject(orderPathShape('live')),
};
