// §3.4, G37, OD-54, OD-91: the effective privileges in each database equal the grant
// manifest (packages/db/src/grants.ts), both ways, for every group role, every LOGIN role
// of both bindings and PUBLIC; the roles' attributes, memberships and ownership; the
// database ACLs; and the role secrets the Jest workers get. Adapted from the method of
// inflect-compliance tests/guardrails/rls-coverage.test.ts: derive the inventory from the
// live catalog and compare by set equality, failing with the exact name.
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  COLUMN_PRIVILEGES,
  GRANTS,
  INVOKER_FUNCTION_GRANTS,
  SCHEMA_USAGE,
  SECURITY_DEFINER_FUNCTIONS,
  TABLE_PRIVILEGES,
  type TableGrants,
} from '../../packages/db/src/grants.ts';
import { BINDINGS, ROLE_BASES, loginRole, migratorRole, secretFileName, type Binding, type RoleBase } from '../../packages/db/src/roles.ts';
import { OwnerCommandRepository } from '../../packages/db/src/repositories/owner-command.ts';
import { connectAs, dbClientAs, realDatabase, runRecord, testDatabase, type RoleConnection, type TestDatabase } from '../helpers/db/harness.ts';
import { functionGrantProblems, type FunctionPrivilegeRow } from '../helpers/function-grants.ts';

jest.setTimeout(60_000);

const ALL_LOGIN = BINDINGS.flatMap((b) => ROLE_BASES.map((base) => loginRole(base, b)));
const MIGRATORS = BINDINGS.map(migratorRole);
const baseOf = (role: string): RoleBase | null => {
  if ((ROLE_BASES as readonly string[]).includes(role)) return role as RoleBase;
  const m = /^(.*)_(paper|live)$/.exec(role);
  return m !== null && (ROLE_BASES as readonly string[]).includes(m[1] as string) ? (m[1] as RoleBase) : null;
};
/** Every role whose privileges are compared: groups, LOGIN roles of both bindings, PUBLIC. */
const SUBJECTS = [...ROLE_BASES, ...ALL_LOGIN, 'public'];

function expectedTable(g: TableGrants, role: string): Set<string> {
  const base = baseOf(role);
  return new Set(base === null ? [] : (g.tablePrivileges[base] ?? []));
}
function expectedColumn(g: TableGrants, role: string, column: string): Set<string> {
  const base = baseOf(role);
  const out = expectedTable(g, role);
  const cols = base === null ? {} : (g.columnPrivileges[base] ?? {});
  for (const p of COLUMN_PRIVILEGES) if ((cols[p] ?? []).includes(column)) out.add(p);
  return new Set([...out].filter((p) => (COLUMN_PRIVILEGES as readonly string[]).includes(p)));
}

async function compareWithManifest(c: RoleConnection, includeTestOnly: boolean): Promise<string[]> {
  const problems: string[] = [];
  const tables = (
    await c.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f') ORDER BY 1`,
    )
  ).map((r) => r.relname);
  const manifest = GRANTS.filter((g) => includeTestOnly || !g.testOnly);
  const named = manifest.map((g) => g.table).sort();
  if (JSON.stringify(tables) !== JSON.stringify(named)) problems.push(`tables ${JSON.stringify(tables)} != manifest ${JSON.stringify(named)}`);
  for (const g of manifest.filter((m) => tables.includes(m.table))) {
    const cols = (
      await c.query<{ attname: string }>(
        `SELECT attname FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attnum`,
        [`public.${g.table}`],
      )
    ).map((r) => r.attname);
    const rows = await c.query<{ role: string; priv: string; ok: boolean }>(
      `SELECT r.role, p.priv, has_table_privilege(r.role, $1, p.priv) AS ok
         FROM unnest($2::text[]) AS r(role), unnest($3::text[]) AS p(priv)`,
      [`public.${g.table}`, SUBJECTS, TABLE_PRIVILEGES],
    );
    for (const r of rows) {
      if (r.ok !== expectedTable(g, r.role).has(r.priv)) problems.push(`${g.table}: ${r.role} ${r.priv} is ${r.ok}`);
    }
    const crow = await c.query<{ role: string; col: string; priv: string; ok: boolean }>(
      `SELECT r.role, col, p.priv, has_column_privilege(r.role, $1, col, p.priv) AS ok
         FROM unnest($2::text[]) AS r(role), unnest($3::text[]) AS col, unnest($4::text[]) AS p(priv)`,
      [`public.${g.table}`, SUBJECTS, cols, COLUMN_PRIVILEGES],
    );
    for (const r of crow) {
      if (r.ok !== expectedColumn(g, r.role, r.col).has(r.priv)) problems.push(`${g.table}.${r.col}: ${r.role} ${r.priv} is ${r.ok}`);
    }
  }
  // CREATE on no schema; USAGE on public exactly for SCHEMA_USAGE and their LOGIN roles.
  const schemas = await c.query<{ role: string; nspname: string; create: boolean; usage: boolean }>(
    `SELECT r.role, n.nspname, has_schema_privilege(r.role, n.oid, 'CREATE') AS create,
            has_schema_privilege(r.role, n.oid, 'USAGE') AS usage
       FROM unnest($1::text[]) AS r(role), pg_namespace n
      WHERE n.nspname !~ '^pg_(toast_)?temp_'`,
    [SUBJECTS],
  );
  for (const s of schemas) {
    if (s.create) problems.push(`schema ${s.nspname}: ${s.role} holds CREATE`);
    if (s.nspname === 'public') {
      const base = baseOf(s.role);
      const want = base !== null && SCHEMA_USAGE.includes(base);
      if (s.usage !== want) problems.push(`schema public: ${s.role} USAGE is ${s.usage}`);
    }
  }
  // EXECUTE on a function outside the system schemas exactly as SECURITY_DEFINER_FUNCTIONS
  // and INVOKER_FUNCTION_GRANTS say (Step 0d), and on nothing else.
  const fns = await c.query<{ role: string; schema: string; name: string; args: string; secdef: boolean; ok: boolean }>(
    `SELECT r.role, n.nspname AS schema, p.proname AS name, pg_get_function_identity_arguments(p.oid) AS args,
            p.prosecdef AS secdef, has_function_privilege(r.role, p.oid, 'EXECUTE') AS ok
       FROM unnest($1::text[]) AS r(role), pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')`,
    [SUBJECTS],
  );
  const rows: FunctionPrivilegeRow[] = fns.map((f) => ({
    role: f.role, schema: f.schema, name: f.name, identityArgs: f.args, securityDefiner: f.secdef, ok: f.ok,
  }));
  problems.push(...functionGrantProblems(rows, baseOf, SECURITY_DEFINER_FUNCTIONS, INVOKER_FUNCTION_GRANTS));
  return problems;
}

const DATABASES: { label: string; db: (b: Binding) => TestDatabase; testOnly: boolean }[] = [
  { label: 'this worker\'s clone', db: testDatabase, testOnly: true },
  { label: 'the real database', db: realDatabase, testOnly: false },
];

test('a manifest copy that drops updater from the ledger append function is reported (planted, no database)', () => {
  const append = SECURITY_DEFINER_FUNCTIONS.find((f) => f.name === 'ledger_append');
  if (append === undefined) throw new Error('the append function is not on SECURITY_DEFINER_FUNCTIONS');
  const rows: FunctionPrivilegeRow[] = [...ROLE_BASES, 'public'].map((role) => ({
    role, schema: 'public', name: append.name, identityArgs: append.identityArgs, securityDefiner: true,
    ok: (append.executableBy as readonly string[]).includes(role),
  }));
  const invoker = INVOKER_FUNCTION_GRANTS.filter(() => false);
  expect(functionGrantProblems(rows, baseOf, SECURITY_DEFINER_FUNCTIONS, invoker)).toEqual([]);
  const planted = SECURITY_DEFINER_FUNCTIONS.map((f) =>
    f === append ? { ...f, executableBy: f.executableBy.filter((b) => b !== 'updater') } : f,
  );
  const key = `public.${append.name}(${append.identityArgs})`;
  expect(functionGrantProblems(rows, baseOf, planted, invoker)).toEqual([`function ${key}: updater EXECUTE is true`]);
  const both = functionGrantProblems(rows, baseOf, SECURITY_DEFINER_FUNCTIONS, [{ ...append, schema: 'public' }]);
  expect(both).toContain(`function ${key} is on both lists`);
});

describe.each(BINDINGS)('%s', (binding) => {
  test.each(DATABASES)('effective privileges in $label equal the grant manifest, both ways', async ({ db, testOnly }) => {
    const c = await connectAs('desk', binding, db(binding));
    try {
      expect(await compareWithManifest(c, testOnly)).toEqual([]);
    } finally {
      await c.close();
    }
  });

  test('every object in the database is owned by the migrator; no application role owns one', async () => {
    const c = await connectAs('desk', binding);
    try {
      const owners = await c.query<{ kind: string; owner: string }>(
        `SELECT 'class' AS kind, pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
         UNION SELECT 'proc', pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
         UNION SELECT 'type', pg_get_userbyid(t.typowner) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public'
         UNION SELECT 'database', pg_get_userbyid(datdba) FROM pg_database WHERE datname = current_database()`,
      );
      expect(new Set(owners.map((o) => o.owner))).toEqual(new Set([migratorRole(binding)]));
      const appOwned = await c.query(
        `SELECT n.nspname FROM pg_namespace n WHERE pg_get_userbyid(n.nspowner) = ANY($1)`,
        [[...ROLE_BASES, ...ALL_LOGIN]],
      );
      expect(appOwned).toEqual([]);
    } finally {
      await c.close();
    }
  });

  test('desk appends to owner_command through the repository (the one permitted write after 0c)', async () => {
    const db = dbClientAs('desk', binding);
    try {
      await db.transaction((tx) => OwnerCommandRepository.append(tx, { commandId: randomUUID(), accountId: null, body: { permitted: true }, assertion: null }));
    } finally {
      await db.close();
    }
  });
});

test('every role exists once per binding with the expected attributes and memberships', async () => {
  const c = await connectAs('desk', 'paper');
  try {
    const expected = [...ROLE_BASES, ...ALL_LOGIN, ...MIGRATORS];
    const roles = await c.query<{
      rolname: string; rolcanlogin: boolean; rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean;
      rolreplication: boolean; rolbypassrls: boolean;
    }>(
      `SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
         FROM pg_roles WHERE rolname = ANY($1) ORDER BY rolname`,
      [expected],
    );
    expect(roles.map((r) => r.rolname).sort()).toEqual([...expected].sort());
    for (const r of roles) {
      const flags = [r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls];
      expect([r.rolname, flags]).toEqual([r.rolname, [false, false, false, false, false]]);
      expect([r.rolname, r.rolcanlogin]).toEqual([r.rolname, !(ROLE_BASES as readonly string[]).includes(r.rolname)]);
    }
    const edges = await c.query<{ member: string; grp: string }>(
      `SELECT m.rolname AS member, g.rolname AS grp
         FROM pg_auth_members am JOIN pg_roles m ON m.oid = am.member JOIN pg_roles g ON g.oid = am.roleid
        WHERE m.rolname = ANY($1) OR g.rolname = ANY($1) ORDER BY 1, 2`,
      [expected],
    );
    const want = ALL_LOGIN.map((l) => ({ member: l, grp: baseOf(l) as string })).sort((a, b) => a.member.localeCompare(b.member));
    expect(edges).toEqual(want);
  } finally {
    await c.close();
  }
});

test('database ACLs: CONNECT only for the LOGIN roles of the matching binding; no TEMPORARY or CREATE; no way into postgres or template1', async () => {
  const run = runRecord();
  const c = await connectAs('desk', 'paper');
  try {
    const dbs: { name: string; binding: Binding | null }[] = [
      ...BINDINGS.map((b) => ({ name: `granivan_${b}`, binding: b })),
      ...BINDINGS.flatMap((b) => [run.templates[b], ...run.databases[b]].map((name) => ({ name, binding: b }))),
      { name: 'postgres', binding: null },
      { name: 'template1', binding: null },
    ];
    const subjects = [...ROLE_BASES, ...ALL_LOGIN, ...MIGRATORS, 'public'];
    const rows = await c.query<{ role: string; db: string; connect: boolean; temp: boolean; create: boolean }>(
      `SELECT r.role, d.db, has_database_privilege(r.role, d.db, 'CONNECT') AS connect,
              has_database_privilege(r.role, d.db, 'TEMPORARY') AS temp, has_database_privilege(r.role, d.db, 'CREATE') AS create
         FROM unnest($1::text[]) AS r(role), unnest($2::text[]) AS d(db)`,
      [subjects, dbs.map((d) => d.name)],
    );
    const problems: string[] = [];
    for (const r of rows) {
      const d = dbs.find((x) => x.name === r.db);
      const isMigrator = MIGRATORS.includes(r.role);
      const ownsIt = d?.binding !== null && d?.binding !== undefined && r.role === migratorRole(d.binding);
      const wantConnect = d?.binding === null || d === undefined ? false : ownsIt || (ALL_LOGIN.includes(r.role) && r.role.endsWith(`_${d.binding}`));
      if (r.connect !== wantConnect) problems.push(`${r.db}: ${r.role} CONNECT is ${r.connect}`);
      if (!isMigrator && (r.temp || r.create)) problems.push(`${r.db}: ${r.role} TEMPORARY ${r.temp} CREATE ${r.create}`);
    }
    expect(problems).toEqual([]);
  } finally {
    await c.close();
  }
});

test('the workers\' role secrets are exactly the 26 application files, 0400, no trailing newline; no migrator or superuser file', () => {
  const dir = runRecord().roleSecretsDir;
  const want = BINDINGS.flatMap((b) => ROLE_BASES.map((base) => secretFileName(base, b))).sort();
  expect(readdirSync(dir).sort()).toEqual(want);
  for (const f of want) {
    const st = lstatSync(join(dir, f));
    expect([f, st.isFile(), st.mode & 0o777]).toEqual([f, true, 0o400]);
    expect(readFileSync(join(dir, f), 'utf8')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  }
});
