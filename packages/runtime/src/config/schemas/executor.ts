// executor-<binding>: the vault's process. Seals into the ledger, so it carries 0d's keys.
import { z } from 'zod';
import { devOnlyShape, ledger, orderPathShape, type ProfileSchemas } from './common.ts';

export const executorSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev', 'executor'), ledger, ...devOnlyShape }),
  paper: z.strictObject({ ...orderPathShape('paper', 'executor'), ledger }),
  live: z.strictObject({ ...orderPathShape('live', 'executor'), ledger }),
};
