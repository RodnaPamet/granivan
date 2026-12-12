// validator-review-<binding>: the gate's reviewer. No key, no ledger in Step 0e.
import { z } from 'zod';
import { devOnlyShape, orderPathShape, type ProfileSchemas } from './common.ts';

export const validatorReviewSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev', 'validator-review'), ...devOnlyShape }),
  paper: z.strictObject(orderPathShape('paper', 'validator-review')),
  live: z.strictObject(orderPathShape('live', 'validator-review')),
};
