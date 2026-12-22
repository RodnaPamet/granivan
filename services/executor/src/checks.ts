// The executor's readiness checks beyond the runtime's own (Step 1d item 11; G28): the
// ticket public key of its binding, present, 0400 and a parseable Ed25519 key. Step 1e
// verifies every ticket with it.
import { ticketPublicKeyCheck, type ReadyCheck, type StartContext } from '@granivan/runtime';

export function executorChecks(ctx: StartContext): readonly ReadyCheck[] {
  return ctx.entry.orderPath ? [ticketPublicKeyCheck(ctx.secretsRoot, ctx.entry)] : [];
}
