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

/** The authority tables a step has built in a trading database (the rest are test-only stand-ins). */
export const BUILT_AUTHORITY_TABLES: readonly string[] = ['trading_trigger', 'ladder_state'];

/** The five roles that seal into the ledger (Step 0d, item 1): EXECUTE on its two write functions. */
export const LEDGER_ROLES = ['worker', 'validator', 'executor', 'registrar', 'updater'] as const satisfies readonly RoleBase[];
const ledgerRead: Partial<Record<RoleBase, readonly TablePrivilege[]>> = Object.fromEntries(
  LEDGER_ROLES.map((base) => [base, ['SELECT'] as const]),
);

/** Step 1h: the desk's read projections, the only relations desk reads beside account's three columns. */
export const DESK_VIEWS = ['desk_cycle', 'desk_order', 'desk_journal_event', 'desk_position', 'desk_trigger', 'desk_ledger_tail'] as const;

/** The roles that read database_binding: 0d's five ledger roles, and desk and validator_review (Step 0e). */
export const DATABASE_BINDING_READERS = [...LEDGER_ROLES, 'desk', 'validator_review'] as const satisfies readonly RoleBase[];
const databaseBindingRead: Partial<Record<RoleBase, readonly TablePrivilege[]>> = Object.fromEntries(
  DATABASE_BINDING_READERS.map((base) => [base, ['SELECT'] as const]),
);

export const GRANTS: readonly TableGrants[] = [
  // Step 0d grants SELECT to its five ledger roles (the sealer's start check, seam S1);
  // Step 0e to desk and validator_review, the other roles it connects with (plan §5.7).
  { table: 'database_binding', testOnly: false, tablePrivileges: databaseBindingRead, columnPrivileges: {} },
  { table: 'account', testOnly: false, tablePrivileges: {}, columnPrivileges: accountColumns },
  // Step 1g grants executor SELECT for its poll (OD-07); desk stays its only writer.
  {
    table: 'owner_command',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { desk: { INSERT: ['command_id', 'account_id', 'body', 'assertion'] } },
  },
  { table: 'granivan_migration', testOnly: false, tablePrivileges: {}, columnPrivileges: {} },
  // Step 0f: the worker's queue tables (G48: nobody else). The heartbeat is written only
  // through worker_heartbeat_record; there is no DELETE on the idempotency claims.
  { table: 'job_idempotency', testOnly: false, tablePrivileges: { worker: ['SELECT', 'INSERT', 'UPDATE'] }, columnPrivileges: {} },
  { table: 'worker_heartbeat', testOnly: false, tablePrivileges: { worker: ['SELECT'] }, columnPrivileges: {} },
  // Step 1c: the reconciled records (§3.5). executor writes the three columns it supplies
  // (the Reconciler, Step 1e2); worker reads them (the Observer). No other role.
  {
    table: 'reconciled_state',
    testOnly: false,
    tablePrivileges: { worker: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['state_id', 'account_id', 'body'] } },
  },
  // Step 0d: the ledger. No role writes ledger_record or ledger_status; the two
  // SECURITY DEFINER functions below do. vendor_blob's first grant is Step 1c's: the
  // worker stores the ALPACA_MSA bytes the Observer reads (the owner's ruling of
  // 2026-12-12); a put needs SELECT as well as INSERT.
  { table: 'ledger_record', testOnly: false, tablePrivileges: ledgerRead, columnPrivileges: {} },
  { table: 'ledger_status', testOnly: false, tablePrivileges: ledgerRead, columnPrivileges: {} },
  // Step 1d: the validator also reads vendor_blob, for the snapshot and candidate set a
  // Proposal names (ALPACA_MSA, plumbing only, PAPER); it writes IBKR bytes to vendor_blob_ibkr only.
  { table: 'vendor_blob', testOnly: false, tablePrivileges: { worker: ['SELECT', 'INSERT'], validator: ['SELECT'] }, columnPrivileges: {} },
  {
    table: 'vendor_blob_ibkr',
    testOnly: false,
    tablePrivileges: { validator: ['SELECT', 'INSERT'], executor: ['SELECT', 'INSERT'] },
    columnPrivileges: {},
  },
  // Step 1d: the signer's tables. validator writes verdicts and tickets (the columns it
  // supplies; the database stamps the times) and reads both; executor reads tickets and
  // consumes nonces (Step 1e). The account lock is the validator's row lock before its
  // count-then-write check.
  {
    table: 'verdict',
    testOnly: false,
    tablePrivileges: { validator: ['SELECT'] },
    columnPrivileges: { validator: { INSERT: ['verdict_id', 'account_id', 'proposal_record_hash', 'decision', 'broker_nlv_minor', 'body'] } },
  },
  {
    table: 'ticket',
    testOnly: false,
    tablePrivileges: { validator: ['SELECT'], executor: ['SELECT'] },
    columnPrivileges: { validator: { INSERT: ['ticket_id', 'account_id', 'verdict_id', 'nonce', 'body', 'signature', 'expires_at', 'max_loss_minor'] } },
  },
  {
    table: 'ticket_nonce',
    testOnly: false,
    tablePrivileges: { validator: ['SELECT'], executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['nonce', 'account_id'] } },
  },
  {
    table: 'validator_account_lock',
    testOnly: false,
    tablePrivileges: { validator: ['SELECT'] },
    columnPrivileges: { validator: { INSERT: ['account_id'], UPDATE: ['locked_at'] } },
  },
  // Step 1d (item 6a, §3.4, OD-88): validator and executor insert the holds they detect;
  // only executor clears one (UPDATE of cleared_at). Step 1g0 (item 7): worker inserts its
  // calendar hold, and reads the held rows so it holds a code once (the owner's ruling of
  // 2026-12-22); never UPDATE. desk holds nothing.
  {
    table: 'trading_trigger',
    testOnly: false,
    tablePrivileges: { validator: ['SELECT'], worker: ['SELECT'], executor: ['SELECT'] },
    columnPrivileges: {
      validator: { INSERT: ['account_id', 'code', 'scope', 'structure_id'] },
      worker: { INSERT: ['account_id', 'code', 'scope', 'structure_id'] },
      executor: { INSERT: ['account_id', 'code', 'scope', 'structure_id'], UPDATE: ['cleared_at'] },
    },
  },
  // Step 1e: the Executor's tables. executor takes and renews the lease (holder, epoch,
  // expires_at), reads the restore epoch and never writes it, inserts journal rows RESERVED
  // and moves only their state, appends events and its final ticket refusals. No other role.
  {
    table: 'sender_lease',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { UPDATE: ['holder', 'epoch', 'expires_at'] } },
  },
  { table: 'restore_epoch', testOnly: false, tablePrivileges: { executor: ['SELECT'] }, columnPrivileges: {} },
  {
    table: 'order_journal',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: {
      executor: {
        INSERT: [
          'client_order_id',
          'account_id',
          'binding',
          'venue',
          'intent',
          'ticket_id',
          'exit_intent_hash',
          'structure_id',
          'origin',
          'order_body',
          'venue_quote_sha256',
          'pre_send_positions',
          'sender_epoch',
          'restore_epoch',
          'state',
        ],
        UPDATE: ['state'],
      },
    },
  },
  {
    table: 'order_journal_event',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['account_id', 'client_order_id', 'kind', 'from_state', 'to_state', 'evidence'] } },
  },
  {
    table: 'executor_ticket_refusal',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['ticket_id', 'account_id', 'code'] } },
  },
  // Step 1e2: the Reconciler's tables, written and read by executor alone (it runs in the
  // Executor). Each is append-only; the times are the database's.
  {
    table: 'order_execution',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['execution_id', 'account_id', 'client_order_id', 'body'] } },
  },
  {
    table: 'order_fill',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['account_id', 'client_order_id', 'body'] } },
  },
  {
    table: 'reconciliation',
    testOnly: false,
    // Step 1g2: the worker reads the structures as attributed, for its exit rules; never writes.
    tablePrivileges: { executor: ['SELECT'], worker: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['account_id', 'reason', 'outcome', 'body'] } },
  },
  {
    table: 'reconciler_finding',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: {
      executor: { INSERT: ['account_id', 'kind', 'subject', 'contract_key', 'activity_id', 'explains_finding_id', 'structures', 'body'] },
    },
  },
  // Step 1f: the Recorder's mark table, written and read by executor alone (its Recorder step
  // runs in the Executor). Append-only; the time is the database's.
  {
    table: 'recorder_seal',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['account_id', 'source', 'source_id', 'record_seq', 'record_hash'] } },
  },
  // Step 1g: the execution ladder (one owner-signed move per row) and the owner commands the
  // Executor took. executor alone writes and reads both; no agent, model slot or job holds
  // anything on ladder_state (§3.4, G39). Both are append-only; the times are the database's.
  {
    table: 'ladder_state',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['account_id', 'venue', 'strategy', 'command_id', 'body'] } },
  },
  {
    table: 'executor_owner_command',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['account_id', 'source', 'source_id', 'kind', 'outcome', 'code', 'nonce', 'detail'] } },
  },
  // Step 1g2: the worker's ExitIntents (INSERT only: it never reads them back) and what the
  // Executor did with each (executor alone). Both append-only; the times are the database's.
  {
    table: 'exit_intent',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { worker: { INSERT: ['account_id', 'structure_id', 'rule', 'rule_day', 'intent_hash', 'body'] } },
  },
  {
    table: 'exit_intent_event',
    testOnly: false,
    tablePrivileges: { executor: ['SELECT'] },
    columnPrivileges: { executor: { INSERT: ['account_id', 'intent_id', 'kind', 'subject', 'client_order_id', 'oer_actions', 'body'] } },
  },
  // Step 1h: the desk's read projections (§3.2 DESK "read projections", §9.1). Views that
  // name their columns, join the alias and leave out every column that can carry the broker
  // account number or another licence class's bytes; desk reads them and nothing under them.
  ...DESK_VIEWS.map((table) => ({ table, testOnly: false, tablePrivileges: { desk: ['SELECT'] as const }, columnPrivileges: {} })),
  ...AUTHORITY_TABLES.filter((t) => !BUILT_AUTHORITY_TABLES.includes(t)).map((table) => ({ table, testOnly: true, tablePrivileges: {}, columnPrivileges: {} })),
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

/** Step 0d: the ledger's two write functions (OD-86). Neither body names an authority table or the account number. */
export const SECURITY_DEFINER_FUNCTIONS: readonly SecurityDefinerFunction[] = [
  {
    schema: 'public',
    name: 'ledger_append',
    identityArgs:
      'p_chain_id text, p_type text, p_schema_version integer, p_payload text, p_payload_refs text, p_spool_id text, p_lock_timeout_ms integer',
    reason: 'appends one chain record under the chain lock; no role may insert into the chain table itself',
    executableBy: LEDGER_ROLES,
    writesAuthorityTables: [],
    readsBrokerAccountNumber: false,
  },
  {
    schema: 'public',
    name: 'ledger_status_write',
    identityArgs:
      'p_chain_id text, p_process_name text, p_event text, p_sealed_seq bigint, p_failure_code text, p_oldest_unsealed_at timestamp with time zone',
    reason: 'writes the calling role\'s own status row (OD-86); no role may write the status table itself',
    executableBy: LEDGER_ROLES,
    writesAuthorityTables: [],
    readsBrokerAccountNumber: false,
  },  {
    schema: 'public',
    name: 'worker_heartbeat_record',
    identityArgs: 'p_job_class text, p_job_id uuid',
    reason: 'the worker writes its heartbeat only through this function, with database time and its own session user (Step 0f)',
    executableBy: ['worker'],
    writesAuthorityTables: [],
    readsBrokerAccountNumber: false,
  },
  {
    schema: 'public',
    name: 'worker_heartbeat_watch',
    identityArgs: 'p_job_class text',
    reason: 'the worker opens the heartbeat row of a watched job class for its own session user only (Step 0f)',
    executableBy: ['worker'],
    writesAuthorityTables: [],
    readsBrokerAccountNumber: false,
  },
];

/** A SECURITY INVOKER function an application role may execute (Step 0d; pgboss from Step 0f). */
export interface InvokerFunctionGrants {
  readonly schema: 'public' | 'pgboss';
  readonly name: string;
  /** pg_get_function_identity_arguments. */
  readonly identityArgs: string;
  readonly executableBy: readonly RoleBase[];
}

/**
 * Every other function in public that a role may execute. A function in public is on
 * exactly one of this list and SECURITY_DEFINER_FUNCTIONS, or no role holds EXECUTE on it
 * (the append-only helpers, the vendor_blob trigger function).
 */
export const INVOKER_FUNCTION_GRANTS: readonly InvokerFunctionGrants[] = [
  { schema: 'public', name: 'ledger_hash_field', identityArgs: 'v text', executableBy: LEDGER_ROLES },
  {
    schema: 'public',
    name: 'ledger_record_hash',
    identityArgs:
      'p_chain_id text, p_seq bigint, p_prev_hash text, p_type text, p_schema_version integer, p_payload text, p_payload_refs text, p_written_at text, p_spool_id text',
    executableBy: LEDGER_ROLES,
  },
  { schema: 'public', name: 'ledger_instant_text', identityArgs: 't timestamp with time zone', executableBy: LEDGER_ROLES },
  { schema: 'public', name: 'ledger_licence_classes', identityArgs: '', executableBy: LEDGER_ROLES },
  {
    schema: 'public',
    name: 'ledger_writable',
    identityArgs: 'p_chain_id text, p_process_name text, p_seen_limit_ms integer, p_unsealed_limit_ms integer',
    executableBy: LEDGER_ROLES,
  },
  // Step 0f: the two pg-boss functions its worker calls (create_queue for an unpartitioned
  // queue only inserts a row; job_now reads the time). The other four are the owner's.
  { schema: 'pgboss', name: 'create_queue', identityArgs: 'queue_name text, options jsonb', executableBy: ['worker'] },
  { schema: 'pgboss', name: 'job_now', identityArgs: '', executableBy: ['worker'] },
];

/** A privilege on one pgboss relation (Step 0f). Only the worker holds any (G48). */
export interface PgbossRelationGrants {
  readonly relation: string;
  readonly worker: readonly TablePrivilege[];
  /** Column privileges of the worker beyond its table privileges. */
  readonly workerColumns: Partial<Record<ColumnPrivilege, readonly string[]>>;
}

/**
 * What pg-boss 12.41.0 does as the worker, derived from its SQL (implementation note
 * 2026-12-10-step-0f): the job tables are read, written and pruned; the queue and schedule
 * rows are kept by createQueue, updateQueue and schedule; the version row's four
 * maintenance stamps are claimed by the supervisor and the cron monitor; the instance table
 * is read and cleared, its dead rows locked first (a row lock needs UPDATE on one column).
 * Nobody else holds USAGE on the schema. No role holds CREATE on it, TRUNCATE, REFERENCES,
 * TRIGGER or MAINTAIN on its relations, or owns any of them.
 */
export const PGBOSS_RELATION_GRANTS: readonly PgbossRelationGrants[] = [
  ...['job', 'job_common', 'queue', 'schedule', 'subscription', 'job_dependency'].map((relation) => ({
    relation,
    worker: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const,
    workerColumns: {},
  })),
  { relation: 'version', worker: ['SELECT'], workerColumns: { UPDATE: ['cron_on', 'flow_on', 'reindex_on', 'monitor_backoff_on'] } },
  { relation: 'bam', worker: ['SELECT'], workerColumns: {} },
  // The prune's FOR UPDATE SKIP LOCKED needs UPDATE on one column (20261222110000_worker_pgboss_instance_lock).
  { relation: 'instance', worker: ['SELECT', 'DELETE'], workerColumns: { UPDATE: ['stopped_on'] } },
];
