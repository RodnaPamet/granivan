// The role names of the trading databases (docs/roadmap/02-architecture.md §3.4,
// OD-54, plan Q12). The one source for TypeScript; the pytest fixture receives the list
// from scripts/db/test-databases.ts.
//
// In the cluster: one NOLOGIN group role per base (migrations grant to it, so one
// migration set serves both databases), one LOGIN role <base>_<binding> per base and
// binding (a member of its group; CONNECT only on its own binding's database), and one
// migrator_<binding> that owns its binding's database and is used only by the migrate
// command. `library` is not here: it has its own database (OD-71).

export const BINDINGS = ['paper', 'live'] as const;
export type Binding = (typeof BINDINGS)[number];

export const ROLE_BASES = [
  'desk',
  'worker',
  'validator',
  'validator_review',
  'executor',
  'model_read',
  'notifier',
  'registrar',
  'updater',
  'collector',
  'heartbeat',
  'backtest',
  'licence_purge',
] as const;
export type RoleBase = (typeof ROLE_BASES)[number];

/** The nine bases of the Step 0c prompt's list: schema USAGE and the account columns. */
export const PROMPT_ROLE_BASES: readonly RoleBase[] = [
  'desk',
  'worker',
  'validator',
  'validator_review',
  'executor',
  'model_read',
  'notifier',
  'registrar',
  'updater',
];

export function isRoleBase(value: unknown): value is RoleBase {
  return typeof value === 'string' && (ROLE_BASES as readonly string[]).includes(value);
}

export const loginRole = (base: RoleBase, binding: Binding): string => `${base}_${binding}`;
export const migratorRole = (binding: Binding): string => `migrator_${binding}`;

/** db-<base>-<binding>: the binding is the last '-'-separated token (OD-91). */
export const secretFileName = (base: RoleBase | 'migrator', binding: Binding): string => `db-${base}-${binding}`;

export const TRADING_DATABASES: readonly { readonly name: string; readonly binding: Binding }[] = [
  { name: 'granivan_paper', binding: 'paper' },
  { name: 'granivan_live', binding: 'live' },
];

export const tradingDatabase = (binding: Binding): string => `granivan_${binding}`;

/** A test harness database of this binding: a template or a per-worker clone. */
export function isTestDatabaseName(name: string, binding: Binding): boolean {
  return new RegExp(`^granivan_test_[tc]_[0-9a-f]{12}_${binding}(_w[0-9]{1,2})?$`).test(name);
}
