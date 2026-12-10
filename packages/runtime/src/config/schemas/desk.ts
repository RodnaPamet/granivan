// desk: one process for both bindings. Both connection sections are declared in every
// profile; the live one is never opened while LIVE_BINDING_ENABLED is false. No binding
// key: desk's bindings are its two connections.
import { z } from 'zod';
import { connection, probe, shutdownFor, type Profile, type ProfileSchemas } from './common.ts';

const desk = (profile: Profile) =>
  z.strictObject({ profile: z.literal(profile), probe, shutdown: shutdownFor('desk'), connections: z.strictObject({ paper: connection, live: connection }) });

export const deskSchemas: ProfileSchemas = { dev: desk('dev'), paper: desk('paper'), live: desk('live') };
