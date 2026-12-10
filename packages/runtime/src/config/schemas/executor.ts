// executor-<binding>: the vault's process. Seals into the ledger, so it carries 0d's keys.
import { z } from 'zod';
import { ledger, orderPathShape, type ProfileSchemas } from './common.ts';

export const executorSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev'), ledger }),
  paper: z.strictObject({ ...orderPathShape('paper'), ledger }),
  live: z.strictObject({ ...orderPathShape('live'), ledger }),
};
