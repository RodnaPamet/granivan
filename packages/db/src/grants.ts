// The grant manifest: what each group role may do on each table after the migrations.
// It states expectations and generates no SQL (the migrations stay forward-only and
// reviewable); tests/db/role-grants.test.ts compares the database with it both ways. A
// step that adds a table adds its grants in its migration and its entry here in the
// same pull request.
import { PROMPT_ROLE_BASES, type RoleBase } from './roles.ts';

export type TablePrivilege = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'TRUNCATE' | 'REFERENCES' | 'TRIGGER' | 'MAINTAIN';
export type ColumnPrivilege = 'SELECT' | 'INSERT' | 'UPDATE' | 'REFERENCES';

export const TABLE_PRIVILEGES: readonly TablePrivilege[] = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
  'MAINTAIN',
];
export const COLUMN_PRIVILEGES: readonly ColumnPrivilege[] = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'];

export interface TableGrants {
  readonly table: string;
  /** The authority fixtures exist only in test databases (tests/fixtures/db/authority-fixtures.sql). */
  readonly testOnly: boolean;
  readonly tablePrivileges: Partial<Record<RoleBase, readonly TablePrivilege[]>>;
  readonly columnPrivileges: Partial<Record<RoleBase, Partial<Record<ColumnPrivilege, readonly string[]>>>>;
}

const ACCOUNT_ALIAS_COLUMNS = ['account_id', 'alias', 'binding'] as const;
const ACCOUNT_NUMBER_COLUMNS = ['account_id', 'alias', 'binding', 'broker_account_number'] as const;

/** §3.4 alias rule (G37): validator and executor alone may read broker_account_number. */
const accountColumns: TableGrants['columnPrivileges'] = Object.fromEntries(
  PROMPT_ROLE_BASES.map((base) => [
    base,
    { SELECT: base === 'validator' || base === 'executor' ? ACCOUNT_NUMBER_COLUMNS : ACCOUNT_ALIAS_COLUMNS },
  ]),
);

export const AUTHORITY_TABLES = [
  'device_registry',
  'mandate',
  'ladder_state',
  'slot_authority',
  'trading_state',
  'trading_trigger',
  'promotion',
] as const;

export const GRANTS: readonly TableGrants[] = [
  // Step 0e grants SELECT to the roles it connects with (plan §5.7); 0d to its ledger roles.
  { table: 'database_binding', testOnly: false, tablePrivileges: {}, columnPrivileges: {} },
  { table: 'account', testOnly: false, tablePrivileges: {}, columnPrivileges: accountColumns },
  // Step 1g grants executor SELECT for its poll.
  {
    table: 'owner_command',
    testOnly: false,
    tablePrivileges: {},
    columnPrivileges: { desk: { INSERT: ['command_id', 'account_id', 'body', 'assertion'] } },
  },
  { table: 'granivan_migration', testOnly: false, tablePrivileges: {}, columnPrivileges: {} },
  ...AUTHORITY_TABLES.map((table) => ({ table, testOnly: true, tablePrivileges: {}, columnPrivileges: {} })),
];

/** The group roles with USAGE on schema public: the nine bases of the prompt's list. */
export const SCHEMA_USAGE: readonly RoleBase[] = PROMPT_ROLE_BASES;

export interface SecurityDefinerFunction {
  readonly schema: string;
  readonly name: string;
  /** pg_get_function_identity_arguments, e.g. 'text, text'. */
  readonly identityArgs: string;
  /** Why it must run as its owner. */
  readonly reason: string;
  /** EXECUTE is granted to these group roles and nobody else. */
  readonly executableBy: readonly RoleBase[];
  /** The authority tables its body names. */
  readonly writesAuthorityTables: readonly string[];
  /** A literal type: an entry that reads the broker account number does not compile. */
  readonly readsBrokerAccountNumber: false;
}

/** Empty in Step 0c; Step 0d adds the ledger_status writer (OD-86). */
export const SECURITY_DEFINER_FUNCTIONS: readonly SecurityDefinerFunction[] = [];
