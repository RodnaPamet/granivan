// validator-<binding>: the gate's signer. Its signing key path is derived from the
// registry, never configured.
import { z } from 'zod';
import { devOnlyShape, orderPathShape, type ProfileSchemas } from './common.ts';

export const validatorSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...orderPathShape('dev', 'validator'), ...devOnlyShape }),
  paper: z.strictObject(orderPathShape('paper', 'validator')),
  live: z.strictObject(orderPathShape('live', 'validator')),
};
