// The Prisma config used only by scripts/db/check-schema-drift.ts (Step 0c2). Not a
// candidate for Prisma's own discovery (it is not named prisma.config.*), so the root
// prisma.config.ts stays the one config. Prisma resolves these paths from this file's
// directory. The URL is the check role's (scripts/db/lib/check-role.ts) and exists only
// in the child process's environment.
export default {
  schema: process.env['GRANIVAN_DIFF_SCHEMA_DIR'] ?? '../../prisma/schema',
  migrations: { path: '../../prisma/migrations' },
  datasource: { url: process.env['GRANIVAN_DIFF_URL'] ?? '' },
};
