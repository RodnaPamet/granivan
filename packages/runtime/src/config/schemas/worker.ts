// worker-<binding>: the brain's process. Seals into the ledger, so it carries 0d's keys.
// dev_fake_broker is the dev-only key the guard proves is refused in paper and live (Step
// 1a2 decides whether it stays).
import { z } from 'zod';
import { ledger, orderPathShape, type ProfileSchemas } from './common.ts';

export const workerSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev'), ledger, dev_fake_broker: z.boolean() }),
  paper: z.strictObject({ ...orderPathShape('paper'), ledger }),
  live: z.strictObject({ ...orderPathShape('live'), ledger }),
};
