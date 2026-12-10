// The line a migration uses to make a table append-only (the helper of migration
// 20261210180100_append_only_helper). The table must be tagged /// @append-only in its
// Prisma model; tests/db/append-only.test.ts checks both ways.
export function appendOnlySql(table: string): string {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(table)) throw new Error(`appendOnlySql: ${JSON.stringify(table)} is not a table name`);
  return `SELECT granivan_make_append_only('${table}');`;
}
