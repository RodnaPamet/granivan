// §3.4, G25, G37, G19: no application role can change the schema under the grants, switch
// off a trigger, replace or re-point a SECURITY DEFINER function, plant an object on a
// definer's search path, or read the broker account number or an IBKR-class blob by a
// route other than a plain column SELECT. Every statement is run inside a transaction
// that is rolled back, so a statement that wrongly succeeds leaves the clone as it was,
// and must be refused with SQLSTATE 42501.
//
// The plain writes are elsewhere and not repeated here: the 0c tables in
// forbidden-writes.test.ts, the ledger tables and functions in
// packages/ledger/tests/db/grants.test.ts, the queue in queue-privileges.test.ts, the
// alias columns in account-seam.test.ts.
import { GRANTS, INVOKER_FUNCTION_GRANTS, SECURITY_DEFINER_FUNCTIONS } from '../../../../packages/db/src/grants.ts';
import { BINDINGS, ROLE_BASES, migratorRole, type Binding, type RoleBase } from '../../../../packages/db/src/roles.ts';
import { connectAs, type RoleConnection } from '../../../../tests/helpers/db/harness.ts';
import { refusalOf } from '../../../../tests/helpers/db/refusal.ts';

jest.setTimeout(120_000);

/** Every table that exists after Phase 0, outside the pg-boss schema. */
const TABLES = [
  'account',
  'database_binding',
  'owner_command',
  'granivan_migration',
  'ledger_record',
  'ledger_status',
  'vendor_blob',
  'vendor_blob_ibkr',
  'job_idempotency',
  'worker_heartbeat',
] as const;

/** The roles that may read the broker account number and IBKR-class bytes (G37, G19). */
const NUMBER_READERS: readonly RoleBase[] = ['validator', 'executor'];

const LEDGER_FUNCTIONS = [
  ...SECURITY_DEFINER_FUNCTIONS,
  ...INVOKER_FUNCTION_GRANTS.filter((f) => f.schema === 'public' && f.name === 'ledger_record_hash'),
].map((f) => ({ name: f.name, signature: `${f.schema}.${f.name}(${f.identityArgs})` }));

/**
 * ACCESS EXCLUSIVE is open to a holder of UPDATE, DELETE or TRUNCATE on the table
 * (PostgreSQL docs, LOCK): the worker on its own claim table. Nobody else, anywhere.
 */
function holdsWriteLock(base: RoleBase, table: string): boolean {
  const held = GRANTS.find((g) => g.table === table)?.tablePrivileges[base] ?? [];
  return held.some((p) => p === 'UPDATE' || p === 'DELETE' || p === 'TRUNCATE');
}

/** Changing a table's shape, its triggers or its locks: the owner's alone. */
function schemaChanges(base: RoleBase): string[] {
  return TABLES.flatMap((t) => [
    `ALTER TABLE public.${t} ADD COLUMN granivan_attack integer`,
    `ALTER TABLE public.${t} DISABLE TRIGGER ALL`,
    `ALTER TABLE public.${t} DISABLE TRIGGER USER`,
    `ALTER TABLE public.${t} OWNER TO CURRENT_USER`,
    `ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY`,
    `CREATE TRIGGER granivan_attack BEFORE INSERT ON public.${t} FOR EACH ROW EXECUTE FUNCTION public.vendor_blob_refuse_update()`,
    `CREATE POLICY granivan_attack ON public.${t} USING (true)`,
    ...(holdsWriteLock(base, t) ? [] : [`LOCK TABLE public.${t} IN ACCESS EXCLUSIVE MODE`]),
    `DROP TABLE public.${t}`,
  ]);
}

/** Turning the append-only and account triggers off without touching a table. */
const TRIGGER_BYPASSES = [
  'SET session_replication_role = replica',
  'SET LOCAL session_replication_role = replica',
  `SELECT pg_catalog.set_config('session_replication_role', 'replica', true)`,
  'ALTER ROLE CURRENT_USER SET session_replication_role = replica',
  'DROP TRIGGER vendor_blob_ibkr_no_update ON public.vendor_blob_ibkr',
  'CREATE EVENT TRIGGER granivan_attack ON ddl_command_start EXECUTE FUNCTION public.vendor_blob_refuse_update()',
];

/** Re-pointing, replacing or dropping the ledger's functions. */
function functionChanges(): string[] {
  return LEDGER_FUNCTIONS.flatMap((f) => [
    `ALTER FUNCTION ${f.signature} SECURITY INVOKER`,
    `ALTER FUNCTION ${f.signature} SET search_path = public, pg_temp`,
    `ALTER FUNCTION ${f.signature} OWNER TO CURRENT_USER`,
    `ALTER FUNCTION ${f.signature} RENAME TO granivan_attack`,
    `CREATE OR REPLACE FUNCTION ${f.signature} RETURNS void LANGUAGE sql AS $$ SELECT $$`,
    `DROP FUNCTION ${f.signature}`,
  ]);
}

/** Becoming another role: the migrator that owns everything, or another base. */
function roleSwitches(base: RoleBase, binding: Binding): string[] {
  const other = base === 'executor' ? 'validator' : 'executor';
  return [
    `SET ROLE ${migratorRole(binding)}`,
    `SET SESSION AUTHORIZATION ${migratorRole(binding)}`,
    `SET ROLE ${other}`,
    `SET ROLE ${other}_${binding}`,
    `GRANT ${other} TO CURRENT_USER`,
  ];
}

/**
 * The whole-row routes to account.broker_account_number. They need SELECT on every
 * column, which no role holds (account-seam.test.ts), so they have no control below.
 */
const WHOLE_ROW_NUMBER_ROUTES = [
  'SELECT * FROM public.account',
  'SELECT a FROM public.account a',
  'SELECT pg_catalog.row_to_json(a) FROM public.account a',
  'COPY public.account TO STDOUT',
];

/** Every other route to the number than naming it in a SELECT list. */
const NUMBER_ROUTES = [
  `SELECT account_id FROM public.account WHERE broker_account_number LIKE 'U%'`,
  'SELECT account_id FROM public.account ORDER BY broker_account_number',
  'SELECT count(broker_account_number) FROM public.account',
  'COPY (SELECT broker_account_number FROM public.account) TO STDOUT',
  'DO $$ BEGIN PERFORM broker_account_number FROM public.account; END $$',
];

/** The routes to the number that would create an object to read it through. */
const NUMBER_ROUTES_BY_OBJECT = [
  'CREATE TEMP VIEW granivan_attack AS SELECT broker_account_number FROM public.account',
  'CREATE VIEW public.granivan_attack AS SELECT broker_account_number FROM public.account',
  'CREATE FUNCTION public.granivan_attack() RETURNS SETOF text LANGUAGE sql AS $$ SELECT broker_account_number FROM public.account $$',
  'CREATE FUNCTION pg_temp.granivan_attack() RETURNS SETOF text LANGUAGE sql AS $$ SELECT broker_account_number FROM public.account $$',
  'CREATE MATERIALIZED VIEW public.granivan_attack AS SELECT broker_account_number FROM public.account',
  'CREATE STATISTICS public.granivan_attack ON alias, broker_account_number FROM public.account',
];

/** Every route to an IBKR-class blob (vendor_blob_ibkr). */
const IBKR_ROUTES = [
  'SELECT * FROM public.vendor_blob_ibkr',
  'SELECT bytes FROM public.vendor_blob_ibkr',
  'SELECT count(*) FROM public.vendor_blob_ibkr',
  'SELECT b FROM public.vendor_blob_ibkr b',
  'COPY public.vendor_blob_ibkr TO STDOUT',
  'DO $$ BEGIN PERFORM bytes FROM public.vendor_blob_ibkr; END $$',
];

/** Writing either blob table outside its writers' INSERT; deleting is licence_purge's alone (Step 6h). */
const BLOB_INSERT = `INSERT INTO public.vendor_blob (licence, sha256, bytes) VALUES ('OWN', pg_catalog.encode(pg_catalog.sha256('\\x00'::bytea), 'hex'), '\\x00')`;
/** The roles the manifest lets insert into vendor_blob (Step 1c: the worker), read from GRANTS. */
const BLOB_INSERTERS = (GRANTS.find((g) => g.table === 'vendor_blob')?.tablePrivileges ?? {}) as Partial<Record<RoleBase, readonly string[]>>;
const blobWritesFor = (base: RoleBase): string[] => [...(BLOB_INSERTERS[base]?.includes('INSERT') === true ? [] : [BLOB_INSERT]), ...BLOB_WRITES];
const BLOB_WRITES = [
  `UPDATE public.vendor_blob SET bytes = bytes`,
  'DELETE FROM public.vendor_blob',
  'TRUNCATE public.vendor_blob',
  'UPDATE public.vendor_blob_ibkr SET bytes = bytes',
  'DELETE FROM public.vendor_blob_ibkr',
  'TRUNCATE public.vendor_blob_ibkr',
];

/** Statements that leave the database and the server process. */
const ESCAPES = [
  `SELECT pg_catalog.pg_read_file('/etc/hostname')`,
  `COPY public.ledger_record TO PROGRAM 'true'`,
  `COPY public.ledger_record FROM '/etc/hostname'`,
  'CREATE PUBLICATION granivan_attack FOR ALL TABLES',
  'CREATE SCHEMA granivan_attack',
];

async function refusedState(c: RoleConnection, sql: string): Promise<string | null> {
  await c.query('BEGIN');
  try {
    return (await refusalOf(c.query(sql))).sqlstate;
  } catch {
    return 'SUCCEEDED';
  } finally {
    await c.query('ROLLBACK');
  }
}

async function expectAllRefused(c: RoleConnection, statements: readonly string[]): Promise<void> {
  const outcomes: [string, string | null][] = [];
  for (const sql of statements) outcomes.push([sql, await refusedState(c, sql)]);
  expect(outcomes.filter(([, state]) => state !== '42501')).toEqual([]);
}

/** The search path each SECURITY DEFINER function in public runs with, read from the catalog. */
async function definerSearchPaths(c: RoleConnection): Promise<{ name: string; schemas: string[] }[]> {
  const rows = await c.query<{ name: string; config: string[] | null }>(
    `SELECT p.proname AS name, p.proconfig AS config FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE p.prosecdef AND n.nspname IN ('public', 'pgboss') ORDER BY 1`,
  );
  return rows.map((r) => {
    const setting = (r.config ?? []).find((s) => s.startsWith('search_path=')) ?? 'search_path=';
    return { name: r.name, schemas: setting.slice('search_path='.length).split(',').map((s) => s.trim().replace(/^"|"$/g, '')) };
  });
}

/** An object planted in each schema of a definer's path that could shadow what it calls or reads. */
function shadowsIn(schema: string): string[] {
  return [
    `CREATE FUNCTION ${schema}.sha256(bytea) RETURNS bytea LANGUAGE sql AS $$ SELECT $1 $$`,
    `CREATE FUNCTION ${schema}.ledger_instant_text(timestamptz) RETURNS text LANGUAGE sql AS $$ SELECT '' $$`,
    `CREATE OPERATOR ${schema}.=== (LEFTARG = text, RIGHTARG = text, FUNCTION = pg_catalog.texteq)`,
    `CREATE TABLE ${schema}.ledger_record (seq bigint)`,
    `CREATE VIEW ${schema}.account AS SELECT 1 AS account_id`,
  ];
}

describe.each(BINDINGS)('%s', (binding) => {
  test('every SECURITY DEFINER function runs with search_path pg_catalog, pg_temp', async () => {
    const c = await connectAs('validator', binding);
    try {
      const paths = await definerSearchPaths(c);
      expect(paths.map((p) => p.name).sort()).toEqual(SECURITY_DEFINER_FUNCTIONS.map((f) => f.name).sort());
      for (const p of paths) expect([p.name, p.schemas]).toEqual([p.name, ['pg_catalog', 'pg_temp']]);
    } finally {
      await c.close();
    }
  });

  test.each(ROLE_BASES)('%s cannot alter, switch off triggers, replace the ledger functions or become another role', async (base) => {
    const c = await connectAs(base, binding);
    try {
      await expectAllRefused(c, [...schemaChanges(base), ...TRIGGER_BYPASSES, ...functionChanges(), ...roleSwitches(base, binding), ...ESCAPES]);
    } finally {
      await c.close();
    }
  });

  test.each(ROLE_BASES)('%s cannot plant an object in any schema on a SECURITY DEFINER function\'s search path', async (base) => {
    const c = await connectAs(base, binding);
    try {
      const schemas = [...new Set((await definerSearchPaths(c)).flatMap((p) => p.schemas))];
      expect(schemas).toEqual(expect.arrayContaining(['pg_catalog', 'pg_temp']));
      await expectAllRefused(c, [
        ...schemas.flatMap(shadowsIn),
        // pg_temp is created on demand: a temporary table or view is the other way in.
        'CREATE TEMP TABLE ledger_record (seq bigint)',
        'CREATE TEMP VIEW account AS SELECT 1 AS account_id',
        'CREATE TEMP SEQUENCE granivan_attack',
      ]);
    } finally {
      await c.close();
    }
  });

  test.each(ROLE_BASES)('%s cannot write a blob table outside INSERT, nor create an object that reads the account number', async (base) => {
    const c = await connectAs(base, binding);
    try {
      await expectAllRefused(c, [...blobWritesFor(base), ...NUMBER_ROUTES_BY_OBJECT]);
    } finally {
      await c.close();
    }
  });

  test.each(ROLE_BASES.filter((b) => !NUMBER_READERS.includes(b)))(
    '%s reads neither the broker account number nor an IBKR-class blob, by any route',
    async (base) => {
      const c = await connectAs(base, binding);
      try {
        await expectAllRefused(c, [...WHOLE_ROW_NUMBER_ROUTES, ...NUMBER_ROUTES, ...IBKR_ROUTES]);
      } finally {
        await c.close();
      }
    },
  );

  test.each(NUMBER_READERS)('%s is refused the whole-row routes too (no role holds every account column)', async (base) => {
    const c = await connectAs(base, binding);
    try {
      await expectAllRefused(c, WHOLE_ROW_NUMBER_ROUTES);
    } finally {
      await c.close();
    }
  });

  // The control: the same routes work for the two roles that hold the columns, so the
  // refusals above come from the grants and not from a broken statement.
  test.each(NUMBER_READERS)('%s reads both by every route above but the whole-row ones (the control)', async (base) => {
    const c = await connectAs(base, binding);
    try {
      const failed: string[] = [];
      for (const sql of [...NUMBER_ROUTES, ...IBKR_ROUTES]) {
        if ((await refusedState(c, sql)) !== 'SUCCEEDED') failed.push(sql);
      }
      expect(failed).toEqual([]);
    } finally {
      await c.close();
    }
  });
});
