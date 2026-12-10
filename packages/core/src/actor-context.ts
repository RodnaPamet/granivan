// The actor context (Step 0e, item 6): who acts, built once per entry point and passed
// explicitly; never a module-level or ambient value. A JOB or SYSTEM actor has a null id
// and its type, never a made-up person id. Absence only narrows: a null binding allows no
// binding, a null account allows no account.
//
// Pattern only from inflect-compliance src/app-layer/types.ts ("absence is not
// permission") and src/app-layer/context.ts (built once per entry). Left: tenants, roles,
// permissions, and its system context's made-up user id.
import type { Binding } from './binding-token.ts';
import { GranivanError } from './errors.ts';
import type { ProcessEntry, Zone } from './process-registry.ts';

export type ActorType = 'OPERATOR' | 'DEVICE' | 'JOB' | 'SERVICE' | 'SYSTEM';

interface Common {
  readonly zone: Zone;
  readonly binding: Binding | null;
  readonly accountId: string | null;
}

export type ActorContext =
  | (Common & { readonly actorType: 'OPERATOR' | 'DEVICE' | 'SERVICE'; readonly actorId: string })
  | (Common & { readonly actorType: 'JOB' | 'SYSTEM'; readonly actorId: null });

export interface ActorContextInput {
  readonly actorType: ActorType;
  readonly actorId: string | null;
  readonly zone: Zone;
  readonly binding: Binding | null;
  readonly accountId: string | null;
}

const ZONES: readonly Zone[] = ['DESK', 'BRAIN', 'GATE', 'VAULT'];
const TYPES: readonly ActorType[] = ['OPERATOR', 'DEVICE', 'JOB', 'SERVICE', 'SYSTEM'];

export function makeActorContext(i: ActorContextInput): ActorContext {
  if (!TYPES.includes(i.actorType)) throw new GranivanError('CONFIG_REFUSED', 'actor context: unknown actorType');
  if (!ZONES.includes(i.zone)) throw new GranivanError('CONFIG_REFUSED', 'actor context: unknown zone');
  if (i.binding !== null && i.binding !== 'paper' && i.binding !== 'live') throw new GranivanError('CONFIG_REFUSED', 'actor context: unknown binding');
  if (i.accountId !== null && (typeof i.accountId !== 'string' || i.accountId === '')) {
    throw new GranivanError('CONFIG_REFUSED', 'actor context: accountId must be null or non-empty');
  }
  const common = { zone: i.zone, binding: i.binding, accountId: i.accountId };
  if (i.actorType === 'JOB' || i.actorType === 'SYSTEM') {
    if (i.actorId !== null) throw new GranivanError('CONFIG_REFUSED', `actor context: a ${i.actorType} actor has a null actorId`);
    return { ...common, actorType: i.actorType, actorId: null };
  }
  if (typeof i.actorId !== 'string' || i.actorId === '') {
    throw new GranivanError('CONFIG_REFUSED', `actor context: a ${i.actorType} actor needs an actorId`);
  }
  return { ...common, actorType: i.actorType, actorId: i.actorId };
}

/** The context a process acts under: SERVICE, its process name, its zone and binding (desk: null). */
export function serviceContext(entry: ProcessEntry): ActorContext {
  return makeActorContext({
    actorType: 'SERVICE',
    actorId: entry.name,
    zone: entry.zone,
    binding: entry.orderPath ? entry.binding : null,
    accountId: null,
  });
}

/** True only when the context carries exactly this binding; a null binding allows none. */
export function bindingAllows(ctx: ActorContext, b: Binding): boolean {
  return ctx.binding !== null && ctx.binding === b;
}

/** True only when the context carries exactly this account; a null account allows none. */
export function accountAllows(ctx: ActorContext, accountId: string | null): boolean {
  return ctx.accountId !== null && accountId !== null && ctx.accountId === accountId;
}
