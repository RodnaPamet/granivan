// The process registry (Step 0e, items 2 and 5; 02-architecture §3.1, §3.2). The one place
// a process declares its kind, zone, binding, database role and the secret names it may
// read. An order-path process takes its binding from its name (`<kind>-<binding>`); desk
// is one process that connects to both bindings and holds no key.
//
// Secret policies (when a declared file is checked):
//   start-required      read and checked at start (database passwords)
//   readiness-checked   not opened at start; checked by readiness (the signing key)
//   checked-if-present  absent is fine; a present file is checked at start, not read
//   live-connection     desk's live password: not opened while LIVE_BINDING_ENABLED is false
import { endsInBinding, tokensOf, type Binding } from './binding-token.ts';

export type Zone = 'DESK' | 'BRAIN' | 'GATE' | 'VAULT';
export type ProcessKind = 'desk' | 'worker' | 'validator' | 'validator-review' | 'executor';
export type OrderPathKind = Exclude<ProcessKind, 'desk'>;
export type RoleBase = 'desk' | 'worker' | 'validator' | 'validator_review' | 'executor';
export type SecretKind = 'db-password' | 'signing-key' | 'ticket-public-key' | 'broker-client-token' | 'hard-caps-public-key';
export type SecretPolicy = 'start-required' | 'readiness-checked' | 'checked-if-present' | 'live-connection';

export interface SecretDecl {
  /** The file name under the secrets root. */
  readonly name: string;
  readonly kind: SecretKind;
  readonly policy: SecretPolicy;
  /** The binding token the name ends in. */
  readonly binding: Binding;
}

export interface OrderPathProcess {
  readonly name: `${OrderPathKind}-${Binding}`;
  readonly kind: OrderPathKind;
  readonly zone: 'BRAIN' | 'GATE' | 'VAULT';
  readonly binding: Binding;
  readonly roleBase: Exclude<RoleBase, 'desk'>;
  readonly secrets: readonly SecretDecl[];
  readonly orderPath: true;
}

export interface DeskProcess {
  readonly name: 'desk';
  readonly kind: 'desk';
  readonly zone: 'DESK';
  readonly roleBase: 'desk';
  readonly connections: { readonly paper: SecretDecl; readonly live: SecretDecl };
  readonly orderPath: false;
}

export type ProcessEntry = OrderPathProcess | DeskProcess;
export type ProcessName = ProcessEntry['name'];

const ZONE: Readonly<Record<OrderPathKind, OrderPathProcess['zone']>> = {
  worker: 'BRAIN',
  validator: 'GATE',
  'validator-review': 'GATE',
  executor: 'VAULT',
};
const ROLE_BASE: Readonly<Record<OrderPathKind, OrderPathProcess['roleBase']>> = {
  worker: 'worker',
  validator: 'validator',
  'validator-review': 'validator_review',
  executor: 'executor',
};

function dbPassword(base: RoleBase, binding: Binding, policy: SecretPolicy = 'start-required'): SecretDecl {
  return { name: `db-${base}-${binding}`, kind: 'db-password', policy, binding };
}

function orderPath(kind: OrderPathKind, binding: Binding): OrderPathProcess {
  const secrets: SecretDecl[] = [dbPassword(ROLE_BASE[kind], binding)];
  // G28: only the validator signer declares a signing key. No key exists before Step 1d (paper) and 7c (live).
  if (kind === 'validator') secrets.push({ name: `ticket-signing-key-${binding}`, kind: 'signing-key', policy: 'readiness-checked', binding });
  if (kind === 'executor') secrets.push({ name: `ticket-public-key-${binding}`, kind: 'ticket-public-key', policy: 'checked-if-present', binding });
  // Step 1b2 (§3.2, §3.5): the token ibkr-orders accepts from its one client. Declared by the
  // Executor and by ibkr-orders only (py/core broker_services.py); the Executor that reads it
  // comes in Step 1e, so until then a present file is checked, an absent one is fine.
  // tests/guards/order-service-client-token-is-held-by-its-executor-only.test.ts holds this.
  if (kind === 'executor') secrets.push({ name: `ibkr-orders-client-token-${binding}`, kind: 'broker-client-token', policy: 'checked-if-present', binding });
  // Step 1e (§6.4.4): the public half of the host console's hard-caps stub signer. Its private
  // half is the operator's file, never declared by any process
  // (tests/guards/hard-caps-signing-key-stays-with-the-operator.test.ts). Absent, every entry
  // is refused HARD_CAPS_UNVERIFIED and exits still go (G11, G12), so a present file is
  // checked and an absent one does not stop the start.
  if (kind === 'executor') secrets.push({ name: `hard-caps-public-key-${binding}`, kind: 'hard-caps-public-key', policy: 'checked-if-present', binding });
  return { name: `${kind}-${binding}`, kind, zone: ZONE[kind], binding, roleBase: ROLE_BASE[kind], secrets, orderPath: true };
}

const KINDS: readonly OrderPathKind[] = ['worker', 'validator', 'validator-review', 'executor'];

const DESK: DeskProcess = {
  name: 'desk',
  kind: 'desk',
  zone: 'DESK',
  roleBase: 'desk',
  connections: { paper: dbPassword('desk', 'paper'), live: dbPassword('desk', 'live', 'live-connection') },
  orderPath: false,
};

/** The nine processes of §3.2: desk, and four order-path kinds per binding. */
export const PROCESSES: Readonly<Record<string, ProcessEntry>> = Object.fromEntries([
  ['desk', DESK],
  ...KINDS.flatMap((k) => (['paper', 'live'] as const).map((b) => [`${k}-${b}`, orderPath(k, b)] as const)),
]);

export function lookupProcess(name: string): ProcessEntry | null {
  return Object.hasOwn(PROCESSES, name) ? (PROCESSES[name] as ProcessEntry) : null;
}

export function roleOf(entry: OrderPathProcess): `${OrderPathProcess['roleBase']}_${Binding}` {
  return `${entry.roleBase}_${entry.binding}`;
}

export function roleOfDesk(binding: Binding): `desk_${Binding}` {
  return `desk_${binding}`;
}

/** The one database-password declaration of an order-path process. */
export function databasePasswordDecl(entry: OrderPathProcess): SecretDecl {
  const d = entry.secrets.find((s) => s.kind === 'db-password');
  if (d === undefined) throw new RangeError(`${entry.name} declares no database password`);
  return d;
}

/** Every secret a process declares (desk: both connections). */
export function declaredSecrets(entry: ProcessEntry): readonly SecretDecl[] {
  return entry.orderPath ? entry.secrets : [entry.connections.paper, entry.connections.live];
}

/**
 * The secret-name rule of an order-path process: every name ends in its binding token and
 * carries no foreign binding token. Returns the offending names.
 */
export function secretNameProblems(entry: OrderPathProcess): string[] {
  const foreign = entry.binding === 'paper' ? 'live' : 'paper';
  return entry.secrets
    .filter((s) => !endsInBinding(s.name, entry.binding) || tokensOf(s.name).includes(foreign) || s.binding !== entry.binding)
    .map((s) => s.name);
}
