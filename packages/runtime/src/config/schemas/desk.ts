// desk: one process for both bindings. Both connection sections are declared in every
// profile; the live one is never opened while LIVE_BINDING_ENABLED is false. No binding
// key: desk's bindings are its two connections.
import { z } from 'zod';
import { connection, devOnlyShape, probe, shutdownFor, type Profile, type ProfileSchemas } from './common.ts';

const deskShape = (profile: Profile) => ({ profile: z.literal(profile), probe, shutdown: shutdownFor('desk'), connections: z.strictObject({ paper: connection, live: connection }) });

export const deskSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...deskShape('dev'), ...devOnlyShape }),
  paper: z.strictObject(deskShape('paper')),
  live: z.strictObject(deskShape('live')),
};
