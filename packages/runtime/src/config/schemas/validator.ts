// validator-<binding>: the gate's signer. Its signing key path is derived from the
// registry, never configured.
import { z } from 'zod';
import { orderPathShape, type ProfileSchemas } from './common.ts';

export const validatorSchemas: ProfileSchemas = {
  dev: z.strictObject(orderPathShape('dev')),
  paper: z.strictObject(orderPathShape('paper')),
  live: z.strictObject(orderPathShape('live')),
};
