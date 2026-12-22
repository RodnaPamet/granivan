// desk: one process for both bindings. Both connection sections are declared in every
// profile; the live one is never opened while LIVE_BINDING_ENABLED is false. No binding
// key: desk's bindings are its two connections.
//
// Step 1h (the view API and the web desk; OD-99, G12, G30): each connection names the account
// desk shows and halts, by alias (never the number, G37); `http` is where the desk listens,
// loopback only, so that only Tailscale Serve on the same host reaches it and no other caller
// can set its identity header; `session` names the file holding the one allowed Tailscale
// login (a host file, never the repository: a missing, empty or unreadable file refuses every
// request) and the session's life; `stream` the SSE tail's poll; `display` when a figure is
// shown with its age.
import { z } from 'zod';
import { absolutePath, connection, devOnlyShape, int, probe, shutdownFor, type Profile, type ProfileSchemas } from './common.ts';

const deskConnection = z.strictObject({ ...connection.shape, account_alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/) });

export const deskHttp = z.strictObject({
  host: z.enum(['127.0.0.1', '::1']),
  // 0 lets a test ask for an ephemeral port; a committed file never holds 0.
  port: int(0, 65535),
});
export const deskSession = z.strictObject({ allowed_login_file: absolutePath, ttl_s: int(60, 86_400) });
export const deskStream = z.strictObject({ poll_ms: int(100, 10_000) });
export const deskDisplay = z.strictObject({ stale_after_s: int(1, 86_400) });

const deskShape = (profile: Profile) => ({
  profile: z.literal(profile),
  probe,
  shutdown: shutdownFor('desk'),
  connections: z.strictObject({ paper: deskConnection, live: deskConnection }),
  http: deskHttp,
  session: deskSession,
  stream: deskStream,
  display: deskDisplay,
});

export const deskSchemas: ProfileSchemas = {
  dev: z.strictObject({ ...deskShape('dev'), ...devOnlyShape }),
  paper: z.strictObject(deskShape('paper')),
  live: z.strictObject(deskShape('live')),
};
