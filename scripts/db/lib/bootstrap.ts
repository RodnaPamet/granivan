// The cluster bootstrap (Step 0c, item 3; OD-54, OD-91): creates the group roles, the
// LOGIN roles <base>_<binding>, the migrators and the trading databases, and writes one
// secret file per LOGIN role. Run once per cluster as the cluster superuser; a second
// run with the same secrets directory plans nothing and changes nothing (no ALTER ROLE
// is ever issued for an existing role, no file is opened for writing).
//
// Two phases: plan reads everything and decides; apply acts only when the plan has no
// problem. Every problem names a role, a file or a database, never a value.
import { closeSync, fsyncSync, lstatSync, openSync, writeSync, constants, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { MigrationConnection as Queryable } from '../../../packages/db/src/migrate/runner.ts';
import {
  ROLE_BASES,
  TRADING_DATABASES,
  loginRole,
  migratorRole,
  secretFileName,
  type Binding,
  type RoleBase,
} from '../../../packages/db/src/roles.ts';
import { readPasswordFile } from '../../../packages/db/src/password-file.ts';
import { databaseAclStatements, maintenanceDatabaseAclStatements } from './database-acl.ts';
import { generatePassword, parseScramVerifier, scramVerifier, scramVerifies } from './scram.ts';
import { quoteIdent, quoteLiteral } from './sql.ts';

export type BootstrapProblemCode =
  | 'BOOTSTRAP_REQUIRES_SUPERUSER'
  | 'BOOTSTRAP_SECRETS_DIR_UNSAFE'
  | 'BOOTSTRAP_ROLE_UNEXPECTED'
  | 'BOOTSTRAP_SECRET_FILE_MISSING'
  | 'BOOTSTRAP_PASSWORD_MISMATCH'
  | 'BOOTSTRAP_DATABASE_UNEXPECTED';

export interface BootstrapProblem {
  readonly code: BootstrapProblemCode;
  readonly subject: string;
  readonly detail: string;
}

export interface ExpectedRole {
  readonly name: string;
  readonly login: boolean;
  /** The one group it is a member of, or null. */
  readonly memberOf: string | null;
  /** For a LOGIN role, its secret file name. */
  readonly secretFile: string | null;
}

export function expectedRoles(bindings: readonly Binding[], bases: readonly RoleBase[] = ROLE_BASES): ExpectedRole[] {
  const roles: ExpectedRole[] = bases.map((b) => ({ name: b, login: false, memberOf: null, secretFile: null }));
  for (const binding of bindings) {
    for (const base of bases) {
      roles.push({ name: loginRole(base, binding), login: true, memberOf: base, secretFile: secretFileName(base, binding) });
    }
    roles.push({ name: migratorRole(binding), login: true, memberOf: null, secretFile: secretFileName('migrator', binding) });
  }
  return roles;
}

export type RoleAction =
  | { readonly kind: 'create'; readonly role: ExpectedRole; readonly passwordFrom: 'file' | 'new' }
  | { readonly kind: 'none'; readonly role: ExpectedRole };

export interface BootstrapPlan {
  readonly problems: readonly BootstrapProblem[];
  readonly roles: readonly RoleAction[];
  readonly createDatabases: readonly { readonly name: string; readonly binding: Binding }[];
  readonly databases: readonly { readonly name: string; readonly binding: Binding }[];
}

type RoleRow = {
  rolname: string;
  rolsuper: boolean;
  rolinherit: boolean;
  rolcreaterole: boolean;
  rolcreatedb: boolean;
  rolcanlogin: boolean;
  rolreplication: boolean;
  rolbypassrls: boolean;
  rolpassword: string | null;
};

export function checkSecretsDir(dir: string, uid: number): BootstrapProblem | null {
  let st;
  try {
    st = lstatSync(dir);
  } catch {
    return { code: 'BOOTSTRAP_SECRETS_DIR_UNSAFE', subject: dir, detail: 'does not exist' };
  }
  if (!st.isDirectory()) return { code: 'BOOTSTRAP_SECRETS_DIR_UNSAFE', subject: dir, detail: 'is not a directory' };
  if (st.uid !== uid) return { code: 'BOOTSTRAP_SECRETS_DIR_UNSAFE', subject: dir, detail: 'is not owned by this user' };
  if ((st.mode & 0o777) !== 0o700) {
    return { code: 'BOOTSTRAP_SECRETS_DIR_UNSAFE', subject: dir, detail: `has mode ${(st.mode & 0o777).toString(8)}, not 700` };
  }
  return null;
}

export async function planBootstrap(
  conn: Queryable,
  bindings: readonly Binding[],
  secretsDir: string,
  opts: { readonly uid: number; readonly bases?: readonly RoleBase[]; readonly databases?: boolean } = {
    uid: process.getuid?.() ?? -1,
  },
): Promise<BootstrapPlan> {
  const problems: BootstrapProblem[] = [];
  const su = await conn.query<{ rolsuper: boolean }>('SELECT rolsuper FROM pg_roles WHERE rolname = current_user');
  if (su.rows[0]?.rolsuper !== true) {
    return {
      problems: [{ code: 'BOOTSTRAP_REQUIRES_SUPERUSER', subject: 'current_user', detail: 'is not the cluster superuser' }],
      roles: [],
      createDatabases: [],
      databases: [],
    };
  }
  const dirProblem = checkSecretsDir(secretsDir, opts.uid);
  if (dirProblem !== null) problems.push(dirProblem);

  const expected = expectedRoles(bindings, opts.bases);
  const names = expected.map((r) => r.name);
  const rows = await conn.query<RoleRow>(
    `SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls, rolpassword
       FROM pg_authid WHERE rolname = ANY($1)`,
    [names],
  );
  const byName = new Map(rows.rows.map((r) => [r.rolname, r]));
  const edges = await conn.query<{ member: string; grp: string }>(
    `SELECT m.rolname AS member, g.rolname AS grp
       FROM pg_auth_members am JOIN pg_roles m ON m.oid = am.member JOIN pg_roles g ON g.oid = am.roleid
      WHERE m.rolname = ANY($1) OR g.rolname = ANY($1)`,
    [names],
  );
  const allowedMembers = new Map<string, Set<string>>();
  for (const r of expected) {
    if (r.memberOf !== null) {
      const set = allowedMembers.get(r.memberOf) ?? new Set<string>();
      set.add(r.name);
      allowedMembers.set(r.memberOf, set);
    }
  }
  const expectedByName = new Map(expected.map((r) => [r.name, r]));
  for (const e of edges.rows) {
    const member = expectedByName.get(e.member);
    const group = expectedByName.get(e.grp);
    // An edge is expected only when the member is a LOGIN role of the group's base. A
    // LOGIN role of a binding not being bootstrapped is still a member of its group: the
    // other binding's base name is the only other expected member.
    const sameBase = /^(.*)_(paper|live)$/.exec(e.member)?.[1] === e.grp;
    const ok = group !== undefined && !group.login && sameBase && (member === undefined || member.memberOf === e.grp);
    if (!ok) {
      problems.push({ code: 'BOOTSTRAP_ROLE_UNEXPECTED', subject: e.member, detail: `is a member of ${e.grp}` });
    }
  }

  const roles: RoleAction[] = [];
  for (const r of expected) {
    const row = byName.get(r.name);
    const filePath = r.secretFile === null ? null : join(secretsDir, r.secretFile);
    const fileExists = filePath !== null && dirProblem === null && existsSync(filePath);
    if (row !== undefined) {
      const attrsOk =
        !row.rolsuper &&
        !row.rolcreaterole &&
        !row.rolcreatedb &&
        !row.rolreplication &&
        !row.rolbypassrls &&
        row.rolinherit &&
        row.rolcanlogin === r.login &&
        (r.login || row.rolpassword === null);
      if (!attrsOk) {
        problems.push({ code: 'BOOTSTRAP_ROLE_UNEXPECTED', subject: r.name, detail: 'has unexpected attributes' });
      }
      if (r.memberOf !== null && !edges.rows.some((e) => e.member === r.name && e.grp === r.memberOf)) {
        problems.push({ code: 'BOOTSTRAP_ROLE_UNEXPECTED', subject: r.name, detail: `is not a member of ${r.memberOf}` });
      }
      if (r.login && filePath !== null && dirProblem === null) {
        if (!fileExists) {
          problems.push({ code: 'BOOTSTRAP_SECRET_FILE_MISSING', subject: r.secretFile ?? r.name, detail: `role ${r.name} exists` });
        } else {
          let ok: boolean;
          try {
            ok = row.rolpassword !== null && scramVerifies(readPasswordFile(filePath), row.rolpassword);
          } catch {
            ok = false;
          }
          if (!ok) {
            problems.push({
              code: 'BOOTSTRAP_PASSWORD_MISMATCH',
              subject: r.secretFile ?? r.name,
              detail: `does not match the SCRAM verifier of ${r.name}`,
            });
          }
        }
      }
      roles.push({ kind: 'none', role: r });
    } else {
      roles.push({ kind: 'create', role: r, passwordFrom: r.login && fileExists ? 'file' : 'new' });
    }
  }

  const databases = opts.databases === false ? [] : TRADING_DATABASES.filter((d) => bindings.includes(d.binding));
  const createDatabases: { name: string; binding: Binding }[] = [];
  for (const d of databases) {
    const row = await conn.query<{ owner: string }>(
      'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = $1',
      [d.name],
    );
    const owner = row.rows[0]?.owner;
    if (owner === undefined) createDatabases.push(d);
    else if (owner !== migratorRole(d.binding)) {
      problems.push({ code: 'BOOTSTRAP_DATABASE_UNEXPECTED', subject: d.name, detail: `is owned by ${owner}` });
    }
  }
  return { problems, roles, createDatabases, databases };
}

/** O_CREAT | O_EXCL, mode 0400, no trailing newline, fsync the file and the directory. */
function writeSecretFile(dir: string, name: string, value: string): void {
  const fd = openSync(join(dir, name), constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o400);
  try {
    writeSync(fd, value);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  const dfd = openSync(dir, constants.O_RDONLY);
  try {
    fsyncSync(dfd);
  } finally {
    closeSync(dfd);
  }
}

export interface BootstrapSummary {
  readonly rolesCreated: readonly string[];
  readonly filesWritten: readonly string[];
  readonly databasesCreated: readonly string[];
}

export async function applyBootstrap(conn: Queryable, plan: BootstrapPlan, secretsDir: string): Promise<BootstrapSummary> {
  if (plan.problems.length > 0) throw new Error('applyBootstrap: the plan has problems; nothing is applied');
  const filesWritten: string[] = [];
  const verifiers = new Map<string, string>();
  // 1. New secret files first: a crash after this leaves a file without a role, which the
  //    next run completes from the file.
  for (const a of plan.roles) {
    if (a.kind !== 'create' || !a.role.login || a.role.secretFile === null) continue;
    const file = a.role.secretFile;
    let password: string;
    if (a.passwordFrom === 'new') {
      password = generatePassword();
      writeSecretFile(secretsDir, file, password);
      filesWritten.push(file);
    } else {
      password = readPasswordFile(join(secretsDir, file));
    }
    verifiers.set(a.role.name, scramVerifier(password));
  }
  // 2. Roles in one transaction: groups, then LOGIN roles.
  const created: string[] = [];
  const attrs = 'NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT';
  await conn.query('BEGIN');
  try {
    for (const a of plan.roles) {
      if (a.kind === 'create' && !a.role.login) {
        await conn.query(`CREATE ROLE ${quoteIdent(a.role.name)} NOLOGIN ${attrs}`);
        created.push(a.role.name);
      }
    }
    for (const a of plan.roles) {
      if (a.kind !== 'create' || !a.role.login) continue;
      const verifier = verifiers.get(a.role.name);
      if (verifier === undefined || parseScramVerifier(verifier) === null) throw new Error(`no verifier for ${a.role.name}`);
      const inRole = a.role.memberOf === null ? '' : ` IN ROLE ${quoteIdent(a.role.memberOf)}`;
      await conn.query(`CREATE ROLE ${quoteIdent(a.role.name)} LOGIN ${attrs}${inRole} PASSWORD ${quoteLiteral(verifier)}`);
      created.push(a.role.name);
    }
    await conn.query('COMMIT');
  } catch (err) {
    await conn.query('ROLLBACK');
    throw err;
  }
  // 3. Databases (outside a transaction, as PostgreSQL requires), then their ACLs.
  for (const d of plan.createDatabases) {
    await conn.query(`CREATE DATABASE ${quoteIdent(d.name)} OWNER ${quoteIdent(migratorRole(d.binding))}`);
  }
  for (const d of plan.databases) {
    for (const s of databaseAclStatements(d.name, d.binding)) await conn.query(s);
  }
  if (plan.databases.length > 0) {
    for (const s of maintenanceDatabaseAclStatements()) await conn.query(s);
  }
  return { rolesCreated: created, filesWritten, databasesCreated: plan.createDatabases.map((d) => d.name) };
}
