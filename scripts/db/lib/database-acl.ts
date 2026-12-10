// The one database ACL definition, used by the bootstrap and by the test harness (a
// database made from a TEMPLATE does not copy the template's ACL: PostgreSQL docs,
// CREATE DATABASE). PUBLIC loses CONNECT and TEMPORARY; the LOGIN roles of the matching
// binding alone get CONNECT. A group role gets none: a grant to `desk` would let
// desk_live into the paper database.
import { ROLE_BASES, loginRole, type Binding } from '../../../packages/db/src/roles.ts';
import { quoteIdent } from './sql.ts';

export function databaseAclStatements(database: string, binding: Binding): string[] {
  const db = quoteIdent(database);
  return [
    `REVOKE CONNECT, TEMPORARY ON DATABASE ${db} FROM PUBLIC`,
    `GRANT CONNECT ON DATABASE ${db} TO ${ROLE_BASES.map((b) => quoteIdent(loginRole(b, binding))).join(', ')}`,
  ];
}

/** Without these, every application role could connect to postgres and create pg_temp objects. */
export function maintenanceDatabaseAclStatements(): string[] {
  return [
    'REVOKE CONNECT, TEMPORARY ON DATABASE "postgres" FROM PUBLIC',
    'REVOKE CONNECT, TEMPORARY ON DATABASE "template1" FROM PUBLIC',
  ];
}
