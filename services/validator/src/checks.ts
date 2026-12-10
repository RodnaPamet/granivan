// The validator's readiness checks beyond the runtime's own (Step 0e, spec 2.1.1; G28).
import { signingKeyCheck, type ReadyCheck, type StartContext } from '@granivan/runtime';

export function validatorChecks(ctx: StartContext): readonly ReadyCheck[] {
  return ctx.entry.orderPath ? [signingKeyCheck(ctx.secretsRoot, ctx.entry)] : [];
}
