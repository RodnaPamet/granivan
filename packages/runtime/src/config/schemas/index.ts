// One schema set per process kind.
import type { ProcessKind } from '@granivan/core';
import type { ProfileSchemas } from './common.ts';
import { deskSchemas } from './desk.ts';
import { executorSchemas } from './executor.ts';
import { validatorReviewSchemas } from './validator-review.ts';
import { validatorSchemas } from './validator.ts';
import { workerSchemas } from './worker.ts';

export const SCHEMAS_BY_KIND: Readonly<Record<ProcessKind, ProfileSchemas>> = {
  desk: deskSchemas,
  worker: workerSchemas,
  validator: validatorSchemas,
  'validator-review': validatorReviewSchemas,
  executor: executorSchemas,
};

export { PROFILES, type Profile, type ProfileSchemas } from './common.ts';
